import assert from 'node:assert/strict'
import test from 'node:test'

// Keep this suite entirely on the local gateway. No external hosts or real accounts.
const origin = 'http://127.0.0.1:8080'

function send(body, headers = {}) {
  return fetch(origin + '/api/genie', {
    method: 'POST',
    redirect: 'error',
    headers: { origin, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

test('the application page is private and cannot be framed', async () => {
  const res = await fetch(origin)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  assert.match(res.headers.get('cache-control'), /no-store/)
  assert.match(
    res.headers.get('content-security-policy'),
    /frame-ancestors 'none'/,
  )
  assert.equal(res.headers.get('x-powered-by'), null)
})

test('the browser policy uses fresh nonces for the app scripts', async () => {
  const nonces = new Set()
  for (let i = 0; i < 2; i++) {
    const response = await fetch(origin)
    const policy = response.headers.get('content-security-policy')
    assert.doesNotMatch(policy, /unsafe-eval|unsafe-inline/)
    const nonce = policy.match(/'nonce-([^']+)'/)[1]
    const html = await response.text()
    assert.ok(html.includes('nonce="' + nonce + '"'))
    nonces.add(nonce)
  }
  assert.equal(nonces.size, 2)
})

test('web state requires an authenticated session', async () => {
  const response = await send({ name: 'me' })
  assert.equal(response.status, 401)
  assert.match(response.headers.get('cache-control'), /no-store/)
})

test('the web API requires same-origin JSON requests', async () => {
  const body = { name: 'me' }
  for (const headers of [
    { origin: 'https://example.test' },
    { 'sec-fetch-site': 'cross-site' },
    { 'content-type': 'text/plain' },
  ]) {
    assert.equal((await send(body, headers)).status, 403)
  }
})

test('unexpected input has a small, generic error response', async () => {
  const response = await send(null)
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), { error: 'Invalid request' })
})

test('the gateway only publishes the intended commerce contract', async () => {
  assert.equal((await fetch(origin + '/api/me')).status, 404)
  assert.equal((await fetch(origin + '/mcp', { method: 'POST' })).status, 401)
})

test('oversized web requests are refused before processing', async () => {
  const response = await send({ name: 'me', args: { text: 'x'.repeat(65536) } })
  assert.equal(response.status, 413)
})

test('a guest session remains server-managed and is revoked at logout', async () => {
  const response = await send({
    name: 'guest',
    args: { city: 'Pune', diet: 'veg' },
  })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).token, undefined)
  const issued = response.headers.get('set-cookie')
  assert.ok(issued.includes('HttpOnly') && /samesite=strict/i.test(issued))
  const auth = { cookie: issued.split(';')[0] }
  assert.equal((await send({ name: 'me' }, auth)).status, 200)
  assert.equal((await send({ name: 'logout' }, auth)).status, 200)
  assert.equal((await send({ name: 'me' }, auth)).status, 401)
})
