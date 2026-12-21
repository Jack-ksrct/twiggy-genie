import http from 'node:http'
import { URL } from 'node:url'
const port = Number(process.env.PORT || 8080)
const allowed = new Set(['/mcp', '/api/eval/token'])
// Bound unauthenticated account creation and inference requests at the edge.
const windows = new Map()
setInterval(() => windows.clear(), 60_000).unref()

// Expose only the challenge contract, storefront and Next server actions.
// Keep commerce admin, database and model ports private.
http
  .createServer(
    { requestTimeout: 30_000, headersTimeout: 15_000 },
    (req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Frame-Options', 'DENY')
      if (process.env.COOKIE_SECURE === '1')
        res.setHeader('Strict-Transport-Security', 'max-age=31536000')
      if (!['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS'].includes(req.method))
        return res.writeHead(405).end()
      if (!req.url.startsWith('/') || req.url.startsWith('//'))
        return res.writeHead(400).end()
      const uri = URL.parse(req.url, 'http://localhost')
      if (!uri || uri.hostname !== 'localhost') return res.writeHead(400).end()
      const path = uri.pathname
      if (req.method === 'POST') {
        const key = req.socket.remoteAddress + (path === '/mcp' ? 'mcp' : 'web')
        const n = 1 + (windows.get(key) || 0)
        windows.set(key, n)
        if (n > (path === '/mcp' ? 3000 : 240)) return res.writeHead(429).end()
      }
      if (path.startsWith('/api/') || path === '/mcp')
        res.setHeader('Cache-Control', 'private, no-store')
      if (req.method === 'DELETE' && path !== '/mcp')
        return res.writeHead(405).end()
      if (
        path.startsWith('/api/') &&
        !allowed.has(path) &&
        path !== '/api/genie'
      )
        return res.writeHead(404).end()
      const backend = allowed.has(path)
      const headers = { ...req.headers }
      for (const key of Object.keys(headers)) {
        if (key.startsWith('x-forwarded-') || key === 'forwarded')
          delete headers[key]
      }
      if (backend) {
        headers.host = '127.0.0.1:8000'
        delete headers.cookie
        delete headers['x-twiggy-client']
      }
      if (Number(headers['content-length']) > 65536)
        return res.writeHead(413).end()
      const upstream = http.request(
        {
          hostname: '127.0.0.1',
          port: backend ? 8000 : 3000,
          path: req.url,
          method: req.method,
          headers,
        },
        (response) => {
          res.writeHead(response.statusCode, response.headers)
          response.pipe(res)
        },
      )
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502)
        res.end()
      })
      req.on('aborted', () => upstream.destroy())
      if (!headers['transfer-encoding']) return req.pipe(upstream)
      // Hold chunked bodies until the whole request fits the same 64 KiB limit.
      let received = 0
      const chunks = []
      req.on('data', (chunk) => {
        received += chunk.length
        if (received <= 65536) chunks.push(chunk)
        else if (!res.headersSent) {
          res.writeHead(413).end()
          upstream.destroy()
        }
      })
      req.on('end', () => {
        if (received <= 65536) upstream.end(Buffer.concat(chunks))
      })
    },
  )
  .listen(port, process.env.BIND_HOST || '127.0.0.1')
