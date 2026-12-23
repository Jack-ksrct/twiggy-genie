// Run in isolation with the production ports free. These stand-ins start late
// on purpose, recreating the first request to a newly started container.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import http from 'node:http'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

test(
  'the first page and a concurrent POST wait for startup without replay',
  {
    timeout: 15000,
  },
  async (t) => {
    const origin = 'http://127.0.0.1:18080'
    const processGateway = spawn(
      process.execPath,
      [fileURLToPath(new URL('../../runtime/gateway.mjs', import.meta.url))],
      {
        env: {
          ...process.env,
          PORT: '18080',
          COOKIE_SECURE: '0',
          PUBLIC_ORIGIN: origin,
          BIND_HOST: '127.0.0.1',
        },
        stdio: 'inherit',
      },
    )
    t.after(() => processGateway.kill())
    for (let i = 0; i < 100; i++) {
      const probe = await fetch(origin + '/api/me').catch(() => null)
      if (probe?.status === 404) break
      await delay(30)
    }
    const page = fetch(origin)
    const submit = fetch(origin + '/api/eval/token', {
      method: 'POST',
      body: 'simulated request',
    })
    let writes = 0
    for (const port of [3000, 8000]) {
      await delay(250)
      const server = http.createServer(async (req, res) => {
        if (req.method === 'POST') {
          writes++
          let body = ''
          for await (const chunk of req) body += chunk
          return res.end(body)
        }
        res.end(port === 3000 ? 'storefront' : 'ready')
      })
      server.listen(port, '127.0.0.1')
      await once(server, 'listening')
      t.after(() => server.close())
    }
    const [home, token] = await Promise.all([page, submit])
    assert.equal(home.status, 200)
    assert.equal(await home.text(), 'storefront')
    assert.equal(token.status, 200)
    assert.equal(await token.text(), 'simulated request')
    assert.equal(writes, 1)
  },
)
