// One host, two independent guest cookie jars and a simulated checkout.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:8080'
const site =
  process.env.COOKIE_SECURE === '1' && !process.env.WEB_ORIGIN
    ? 'https://127.0.0.1:8080'
    : origin

function browser() {
  const cookies = new Map()
  let tag
  return async (name, args = {}, expected = 200) => {
    const response = await fetch(origin + '/api/genie', {
      method: 'POST',
      headers: {
        origin: site,
        'content-type': 'application/json',
        cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '),
        ...(tag ? { 'x-twiggy-session': tag } : {}),
      },
      body: JSON.stringify({ name, args }),
    })
    const result = await response.json()
    assert.equal(
      response.status,
      expected,
      name + ' ' + (result?.error || response.status),
    )
    for (const record of response.headers.getSetCookie()) {
      assert.match(record, /HttpOnly/i)
      assert.match(record, /SameSite=Strict/i)
      if (site.startsWith('https:')) {
        assert.match(record, /^__Host-/)
        assert.match(record, /;\s*Secure/i)
      }
      const [key, value] = record.split(';')[0].split('=')
      cookies.set(key, value)
    }
    if (result?.sessionTag) tag = result.sessionTag
    return result
  }
}

const host = browser(),
  friend = browser(),
  other = browser()
const account = await host('signup', {
  email: randomUUID() + '@example.test',
  password: 'Aa1!' + randomUUID(),
  profile: {
    address: 'Group demo',
    city: 'Bengaluru',
    diet: 'veg',
    budget: 1500,
  },
})
let version = account.cart.version
assert.equal(await host('groupCurrent'), null)
const { code } = await host('groupCreate', { version })
assert.equal((await host('groupCurrent')).code, code)
const invitation = await fetch(origin + '/group/' + code)
assert.equal(invitation.status, 200)
assert.match(invitation.headers.get('content-security-policy') || '', /nonce-/)
assert.match(await invitation.text(), /Group order/i)
const shared = await friend('groupBrowse', { code })
assert.equal(shared.city, 'Bengaluru')
assert.ok(!JSON.stringify(shared).includes('Group demo'))
assert.equal((await other('groupBrowse', { code })).revision, 0)
await friend('groupImport', { code, version, revision: 0 }, 401)
await friend('turn', { text: 'show food', version: 0 }, 401)
if (shared.restaurants.length) {
  const dosa = { dish_id: 'D0001', restaurant_id: 'R001', quantity: 1 }
  const sweet = { dish_id: 'D0151', restaurant_id: 'R007', quantity: 1 }
  const menu = await friend('groupBrowse', {
    code,
    restaurant_id: sweet.restaurant_id,
  })
  assert.ok(menu.menu.some((d) => d.id === sweet.dish_id))
  const seeded = await host('add_to_cart', { ...dosa, version, grouped: true })
  version = seeded.version
  assert.equal((await host('groupCurrent')).changed, true)
  const sync = await host('groupSync', { code, version, revision: 0 })
  assert.equal(sync.items.length, 1)
  const request = { ...sweet, name: 'Sam', code, revision: sync.revision }
  const one = await friend('groupEdit', request)
  assert.equal(one.total_paise, 55555)
  assert.equal(one.items[1].mine, true)
  const stale = await other('groupEdit', request, 409)
  assert.equal(stale.error, 'GROUP_CHANGED')
  const own = await other('groupEdit', { ...request, revision: one.revision })
  assert.deepEqual(
    own.items.map((i) => i.mine),
    [false, false, true],
  )
  const removed = await host('groupRemove', {
    code,
    version,
    revision: own.revision,
    line_id: own.items[2].id,
  })
  const two = await friend('groupEdit', {
    ...request,
    revision: removed.revision,
    quantity: 2,
  })
  assert.equal(two.total_paise, 71095)
  const args = { code, version, revision: two.revision }
  const cart = await host('groupImport', args)
  assert.equal(cart.total_paise, 71095)
  assert.deepEqual(
    cart.items.map((d) => d.quantity),
    [1, 2],
  )
  assert.equal(cart.deliveries.length, 2)
  await host('groupImport', args, 404)
  await friend('groupBrowse', { code }, 404)
  const quote = await host('preview_order', {
    version: cart.version,
    grouped: true,
  })
  assert.equal(quote.receipt.total_paise, 71095)
  const order = await host('confirm', {
    confirmation_id: quote.confirmation_id,
  })
  assert.equal(order.receipt.deliveries.length, 2)
  assert.equal(order.receipt.total_paise, 71095)
  assert.equal(
    (await host('cancel_order', { order_id: order.order_id })).status,
    'CANCELLED',
  )
  const after = await host('me')
  assert.equal(after.orders.length, 1)
  assert.equal((after.basket ?? after.cart).items.length, 0)
  version = after.cart.version
  console.log(
    'Host sync, two guests, conflicting edits, quantities, one import, two deliveries, checkout and cancellation passed',
  )
} else {
  console.log(
    'Kitchens closed. Checked guest visibility and sign-in boundaries. Skipped checkout.',
  )
}
const end = await host('groupCreate', { version })
const guest = browser()
const named = await guest('groupName', { code: end.code, name: '  Ananyá  ' })
assert.equal(named.revision, end.revision + 1)
assert.equal(named.items.length, 0)
await guest('groupName', { code: end.code, name: 'A‮B' }, 422)
const conflict = await guest(
  'groupEdit',
  {
    code: end.code,
    revision: 0,
    restaurant_id: 'R007',
    dish_id: 'D0151',
    quantity: 1,
    name: 'Ananya',
  },
  409,
)
assert.equal(conflict.error, 'GROUP_CHANGED')
await host('groupClose', { code: end.code, version, revision: named.revision })
assert.equal(await host('groupCurrent'), null)
await other('groupBrowse', { code: end.code }, 404)
await host('logout')
console.log('Invitation page, private cookies and link revocation passed')
