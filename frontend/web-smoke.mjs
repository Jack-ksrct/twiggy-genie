import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:8080'
let cookie = ''
async function post(name, args, expected = 200) {
  const res = await fetch(origin + '/api/genie', {
    method: 'POST',
    headers: { origin, cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, args }),
  })
  assert.equal(res.status, expected, name)
  if (res.headers.has('set-cookie')) {
    const value = res.headers.get('set-cookie')
    if (name === 'logout') assert.ok(value.startsWith('twiggy_session=;'))
    else {
      assert.ok(/HttpOnly/i.test(value))
      assert.ok(/SameSite=Strict/i.test(value))
    }
    cookie = value.split(';')[0]
  }
  if (name === 'turn') {
    const stream = (await res.text()).trim().split('\n').map(JSON.parse)
    assert.ok(stream.some((r) => r.progress))
    assert.ok(stream.some((r) => r.reply))
    return stream.at(-1).result
  }
  return res.json()
}
const credentials = {
  email: randomUUID() + '@example.test',
  password: randomUUID(),
}
const profile = {
  address: 'Demo',
  city: 'Mumbai',
  diet: 'veg',
  budget: 500,
  allergens: ['groundnut'],
}
const account = await post('signup', { ...credentials, profile })
assert.deepEqual(account.profile.allergens, ['peanut'])
assert.equal(account.token, undefined)
await post('logout')
await post('me', {}, 401)
await post('login', credentials)
assert.equal((await post('me')).profile.address, 'Demo')
const result = await post('turn', {
  text: 'Mujhe kuch teekha 300 ke andar dikhao',
})
assert.ok(result.plan?.model)
assert.equal(result.limits.cap, 29999)
assert.equal(result.limits.spice, 1)
assert.ok(result.trace.includes('search_restaurants'))
console.log('Web session, Qwen, streaming and Hinglish passed:', result.kind)
await post('logout')
