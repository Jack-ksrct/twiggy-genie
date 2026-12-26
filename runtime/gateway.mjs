import http from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { URL } from 'node:url'
const port = Number(process.env.PORT || 8080)
const secure = process.env.COOKIE_SECURE === '1'
const site = process.env.PUBLIC_ORIGIN && new URL(process.env.PUBLIC_ORIGIN)
const bindHost = process.env.BIND_HOST || '127.0.0.1'
const hosted = secure || !['127.0.0.1', '::1', 'localhost'].includes(bindHost)
if (hosted && (!secure || !site || site.protocol !== 'https:'))
  throw Error(
    'Hosted gateway requires COOKIE_SECURE=1 and an HTTPS PUBLIC_ORIGIN',
  )
if (
  site &&
  (site.protocol !== (secure ? 'https:' : 'http:') ||
    site.pathname !== '/' ||
    site.search ||
    site.hash ||
    site.username ||
    site.password)
)
  throw Error('PUBLIC_ORIGIN must be the exact public origin')
const localHosts = new Set([
  'localhost:' + port,
  '127.0.0.1:' + port,
  '[::1]:' + port,
])
const allowed = new Set(['/mcp', '/api/eval/token'])
// Bound unauthenticated account creation and inference requests at the edge.
const windows = new Map()
setInterval(() => windows.clear(), 60_000).unref()

// The public port can receive traffic before Next or the database-backed
// FastAPI lifespan has started. Share one bounded probe per service. Only
// the local, read-only probes retry, never a user's request.
const readiness = new Map()
function ready(port) {
  if (!readiness.has(port)) readiness.set(port, waitForService(port))
  return readiness.get(port)
}
async function waitForService(port) {
  const started = Date.now()
  const url =
    port === 3000 ? 'http://127.0.0.1:3000/' : 'http://127.0.0.1:8000/docs'
  const deadline = started + 30_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(Math.min(5000, deadline - Date.now())),
      })
      await response.arrayBuffer()
      if (response.ok) {
        console.log('Upstream ready', port, Date.now() - started, 'ms')
        return true
      }
    } catch {
      // Connections can be refused while the service is still binding.
    }
    await delay(125)
  }
  readiness.delete(port)
  console.warn('Upstream startup timed out', port)
  return false
}

// Expose only the challenge contract, storefront and Next server actions.
// Keep commerce admin, database and model ports private.
http
  .createServer(
    { requestTimeout: 30_000, headersTimeout: 15_000 },
    (req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Frame-Options', 'DENY')
      if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
      if (!['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS'].includes(req.method))
        return res.writeHead(405).end()
      if (!req.url.startsWith('/') || req.url.startsWith('//'))
        return res.writeHead(400).end()
      const uri = URL.parse(req.url, 'http://localhost')
      if (!uri || uri.hostname !== 'localhost') return res.writeHead(400).end()
      const path = uri.pathname
      const host = req.headers.host
      if (
        !host ||
        (site ? host !== site.host : !secure && !localHosts.has(host))
      )
        return res.writeHead(421).end()
      const origin = (secure ? 'https://' : 'http://') + host
      const backend = allowed.has(path)
      if (path.startsWith('/api/') || path === '/mcp')
        res.setHeader('Cache-Control', 'private, no-store')
      if (
        (backend || path === '/api/genie') &&
        req.headers.origin !== undefined &&
        req.headers.origin !== origin
      )
        return res.writeHead(403).end()
      if (req.method === 'POST' && !backend && path !== '/api/genie')
        return res.writeHead(404).end()
      if (path === '/api/eval/token' && req.method !== 'POST')
        return res.writeHead(405, { Allow: 'POST' }).end()
      if (
        req.method === 'POST' &&
        req.headers['content-encoding'] &&
        req.headers['content-encoding'] !== 'identity'
      )
        return res.writeHead(415).end()
      if (req.method === 'POST' || path === '/mcp') {
        const key = req.socket.remoteAddress + ':' + path
        const limit =
          path === '/mcp' ? 3000 : path === '/api/eval/token' ? 60 : 240
        const n = 1 + (windows.get(key) || 0)
        windows.set(key, n)
        if (n > limit)
          return res
            .writeHead(429, {
              'Retry-After': '60',
              'Content-Type': 'application/json',
            })
            .end(
              JSON.stringify({ error: 'Please wait a minute and try again.' }),
            )
      }
      if (req.method === 'DELETE' && path !== '/mcp')
        return res.writeHead(405).end()
      if (
        path.startsWith('/api/') &&
        !allowed.has(path) &&
        path !== '/api/genie' &&
        path !== '/api/orders/stream'
      )
        return res.writeHead(404).end()
      const headers = { ...req.headers }
      for (const key of Object.keys(headers)) {
        if (
          key.startsWith('x-forwarded-') ||
          key === 'forwarded' ||
          key.startsWith('x-middleware-') ||
          key.startsWith('x-nextjs-') ||
          key === 'x-twiggy-client'
        )
          delete headers[key]
      }
      if (backend) {
        headers.host = '127.0.0.1:8000'
        delete headers.cookie
        // The public Origin was checked above. Internal MCP sees loopback.
        delete headers.origin
        delete headers['x-twiggy-session']
      } else {
        delete headers.authorization
      }
      if (Number(headers['content-length']) > 65536)
        return res.writeHead(413).end()
      async function forward(body) {
        const target = backend ? 8000 : 3000
        const available = await Promise.all(
          backend ? [ready(8000)] : [ready(3000), ready(8000)],
        )
        if (res.destroyed || req.aborted) return
        if (available.includes(false))
          return res.writeHead(503, { 'Retry-After': '3' }).end()
        const upstream = http.request(
          {
            hostname: '127.0.0.1',
            port: target,
            // Avoid reusing an idle loopback connection after suspension.
            agent: false,
            path: req.url,
            method: req.method,
            headers,
          },
          (response) => {
            res.writeHead(response.statusCode, response.headers)
            response.pipe(res)
          },
        )
        upstream.on('error', (error) => {
          if (res.destroyed) return
          readiness.delete(target)
          console.warn(
            'Upstream request failed',
            target,
            error.code || error.name,
          )
          if (!res.headersSent) res.writeHead(502).end()
          else res.destroy()
        })
        upstream.setTimeout(60000, () => upstream.destroy())
        req.on('aborted', () => upstream.destroy())
        res.on('close', () => {
          if (!res.writableEnded) upstream.destroy()
        })
        if (body) upstream.end(body)
        else req.pipe(upstream)
      }
      if (!headers['transfer-encoding']) return forward()
      // Hold chunked bodies until the whole request fits the same 64 KiB limit.
      let received = 0
      const chunks = []
      req.on('data', (chunk) => {
        received += chunk.length
        if (received <= 65536) chunks.push(chunk)
        else if (!res.headersSent) {
          res.writeHead(413).end()
        }
      })
      req.on('end', () => {
        if (received > 65536) return
        delete headers['transfer-encoding']
        headers['content-length'] = String(received)
        forward(Buffer.concat(chunks))
      })
    },
  )
  .listen(port, bindHost)
