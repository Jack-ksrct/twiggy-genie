import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:8080'
const browserOrigin =
  process.env.COOKIE_SECURE === '1' && !process.env.WEB_ORIGIN
    ? 'https://127.0.0.1:8080'
    : origin
let cookie = ''
let sessionTag
async function post(name, args, expected = 200) {
  if (
    ['turn', 'add_to_cart', 'preview_order'].includes(name) &&
    args?.version == null
  )
    args = { ...args, version: (await post('me')).cart.version }
  const res = await fetch(origin + '/api/genie', {
    method: 'POST',
    headers: {
      origin: browserOrigin,
      cookie,
      'Content-Type': 'application/json',
      ...(sessionTag ? { 'x-twiggy-session': sessionTag } : {}),
    },
    body: JSON.stringify({ name, args }),
  })
  assert.equal(res.status, expected, name)
  if (res.headers.has('set-cookie')) {
    const value = res.headers.get('set-cookie')
    if (name === 'logout') assert.match(value, /^(?:__Host-)?twiggy_session=;/)
    else {
      assert.ok(/HttpOnly/i.test(value))
      assert.ok(/SameSite=Strict/i.test(value))
    }
    cookie = value.split(';')[0]
    if (browserOrigin.startsWith('https://')) {
      assert.ok(value.startsWith('__Host-'))
      assert.match(value, /;\s*Secure/i)
    }
  }
  if (name === 'turn' && expected === 200) {
    const stream = (await res.text()).trim().split('\n').map(JSON.parse)
    assert.ok(stream.some((r) => r.progress))
    assert.equal(
      stream.some((r) => !!r.reply),
      stream.at(-1).result?.kind !== 'added',
    )
    return stream.at(-1).result
  }
  const result = await res.json()
  if (name === 'logout') sessionTag = undefined
  else if (result?.sessionTag) sessionTag = result.sessionTag
  return result
}
const credentials = {
  email: randomUUID() + '@example.test',
  password: 'Aa1!' + randomUUID(),
}
const profile = {
  address: 'Demo',
  city: 'Mumbai',
  diet: 'veg',
  budget: 500,
  allergens: ['groundnut'],
}
assert.equal(await post('session'), null)
await post('guest', profile, 401)
await post('turn', { text: 'vegan', version: 0 }, 401)
await post('listChats', {}, 401)
const account = await post('signup', { ...credentials, profile })
assert.equal((await post('me')).email, credentials.email)
assert.ok(account.sessionSeconds > 0 && account.sessionSeconds <= 43200)
assert.deepEqual(account.profile.allergens, ['peanut'])
assert.equal(account.token, undefined)
assert.ok(account.sessionTag)
const chat = {
  id: randomUUID(),
  create: true,
  messages: [
    { id: randomUUID(), author: 'user', text: 'Meals under ₹300' },
    {
      id: randomUUID(),
      author: 'genie',
      text: 'Here are the matching dishes.',
    },
  ],
}
await post('appendChat', chat)
await post('appendChat', chat)
await post('logout')
await post('me', {}, 401)
await post('turn', { text: 'vegan', version: 0 }, 401)
await post('readChat', { id: chat.id }, 401)
await post('login', { ...credentials, password: randomUUID() }, 401)
await post('discover', {}, 401)
await post('login', credentials)
assert.notEqual(sessionTag, account.sessionTag)
const chats = await post('listChats', { query: 'meals' })
assert.equal(chats.threads.length, 1)
assert.equal(chats.threads[0].title, chat.messages[0].text)
const key = { id: chat.id }
const restoredChat = await post('readChat', key)
assert.deepEqual(
  restoredChat.messages.map((m) => m.text),
  chat.messages.map((m) => m.text),
)
await post('deleteChat', key)
assert.deepEqual((await post('listChats', {})).threads, [])
console.log(
  'Anonymous access denied, sign-in, history search, duplicate retry, re-login and delete passed',
)
assert.equal((await post('me')).profile.address, 'Demo')
const result = await post('turn', {
  text: 'Mujhe kuch teekha 300 ke andar dikhao',
})
assert.ok(result.plan?.model)
assert.equal(result.limits.cap, 29999)
assert.equal(result.limits.spice, 1)
assert.ok(result.trace.includes('search_restaurants'))
console.log('Web session, Qwen, streaming and Hinglish passed:', result.kind)
const state = await post('me')
const revised = await post('profile', {
  version: state.cart.version,
  profile: { city: 'Bengaluru', diet: 'veg', budget: 500, allergens: [] },
})
assert.deepEqual(revised.limits, {})
assert.equal(revised.profile.city, 'Bengaluru')
// Both fixtures are open 10:00–23:00 IST. Avoid crossing a closing boundary.
const minutes = (Math.floor(Date.now() / 60000) + 330) % 1440
const spicyRequest = 'bro karamana sapadu oru 500 kulla suggest pannu bro'
function checkSpicy(result, dishes) {
  assert.equal(result.limits.cap, 50000)
  assert.equal(result.limits.spice, 1)
  assert.ok(dishes?.length)
  for (const dish of dishes) {
    assert.equal(dish.veg_type, 'nonveg')
    assert.ok(dish.spice_level >= 4 && dish.total_paise <= 50000)
    assert.equal(dish.total_paise, dish.price * 105 + 2000)
  }
}
if (minutes >= 120 && minutes < 598) {
  await post('profile', {
    version: revised.cart.version,
    profile: { city: 'Chennai', diet: 'nonveg', budget: 5000, allergens: [] },
  })
  for (const amount of [300, 500]) {
    const turn = await post('turn', {
      text: 'bro suggest me something to eat under ' + amount,
    })
    assert.equal(turn.kind, 'upcoming')
    assert.match(turn.message, /10:00 AM IST/)
    assert.equal(turn.picks, undefined)
    assert.ok(turn.previews.length)
    for (const d of turn.previews) {
      assert.equal(d.veg_type, 'nonveg')
      assert.ok(d.total_paise < amount * 100)
    }
  }
  const spicy = await post('turn', { text: spicyRequest })
  assert.equal(spicy.kind, 'upcoming')
  checkSpicy(spicy, spicy.previews)
  const later = await post('turn', { text: 'order chicken under 500' })
  assert.equal(later.kind, 'upcoming')
  assert.ok(!later.trace.includes('add_to_cart'))
  assert.deepEqual((await post('me')).cart.items, [])
  console.log('Chennai closed-hours search and read-only previews passed')
}
if (minutes >= 600 && minutes < 1378) {
  const first = await post('add_to_cart', {
    restaurant_id: 'R001',
    dish_id: 'D0001',
    quantity: 1,
  })
  const changed = await post('profile', {
    version: first.version,
    profile: { ...revised.profile, diet: 'all' },
  })
  assert.deepEqual(changed.cart.items, first.items)
  const turn = await post('turn', { text: 'Add Rasmalai from Dosa Junction 7' })
  assert.equal(turn.kind, 'suggest')
  assert.ok(turn.picks.length)
  assert.ok(
    turn.picks.every(
      (d) => d.restaurant_id === 'R007' && /rasmalai/i.test(d.name),
    ),
  )
  const before = await post('me')
  assert.deepEqual(before.cart.items, first.items)
  const next = await post('draft', {
    version: before.cart.version,
    restaurant_id: 'R007',
    add: { restaurant_id: 'R007', dish_id: turn.picks[0].id, quantity: 1 },
  })
  assert.deepEqual(next.drafts[0].items, first.items)
  assert.equal(next.cart.items[0].name, turn.picks[0].name)
  const restored = await post('draft', {
    version: next.cart.version,
    restaurant_id: 'R001',
  })
  assert.deepEqual(restored.cart.items, first.items)
  assert.deepEqual(restored.drafts[0].items, next.cart.items)
  const cleared = await post('reset', { version: restored.cart.version })
  assert.deepEqual(cleared.cart.items, [])
  assert.deepEqual(cleared.drafts, [])
  assert.equal(cleared.profile.diet, 'all')
  console.log('Web preferences, named restaurant search and switching passed')
}
// Chennai's R120 is open 18:00–02:00 IST. The backend suite uses a fixed clock.
if (minutes >= 1080 || minutes < 118) {
  const current = await post('me')
  await post('profile', {
    version: current.cart.version,
    profile: { city: 'Chennai', diet: 'nonveg', budget: 5000, allergens: [] },
  })
  const search = await post('turn', {
    text: 'Enakku 300 ku keela kaarama saapadu venum',
  })
  assert.ok(search.plan?.model)
  const saved = {
    version: (await post('me')).cart.version,
    name: 'Kung Pao Chicken (Large)',
    restaurant: 'Urban Point 120',
    servings: 1,
  }
  const live = await post('refreshDish', saved)
  assert.equal(live.picks[0].r.open_hours, '18:00-02:00')
  assert.deepEqual(
    live.picks.map((d) => [d.id, d.total_paise]),
    [['D2991', 21320]],
  )
  assert.deepEqual((await post('me')).cart.items, [])
  await post('refreshDish', { ...saved, version: saved.version + 1 }, 400)
  assert.ok(search.picks?.length)
  assert.ok(
    search.picks.every(
      (d) =>
        d.veg_type === 'nonveg' && d.spice_level >= 4 && d.total_paise < 30000,
    ),
  )
  const line = { restaurant_id: 'R120', dish_id: 'D2991', quantity: 1 }
  const cart = await post('add_to_cart', line)
  assert.equal(cart.total_paise, 21320)
  const edit = { version: cart.version, items: [{ ...line, quantity: 2 }] }
  await post('edit', edit, 400)
  assert.equal((await post('me')).cart.total_paise, 21320)
  const accepted = await post('edit', { ...edit, approved_total_paise: 40640 })
  assert.equal(accepted.total_paise, 40640)
  const next = await post('add_to_cart', line)
  assert.equal(next.total_paise, 59960)
  assert.equal(next.limits.cap, 29999)
  assert.deepEqual(next.limits.profile_budget_for, ['R120'])
  const less = await post('quantity', {
    ...line,
    quantity: 2,
    version: next.version,
  })
  assert.equal(less.total_paise, 40640)
  const old = await post(
    'quantity',
    { ...line, quantity: 0, version: next.version },
    400,
  )
  assert.equal(old.error, 'STALE_CART')
  assert.deepEqual((await post('me')).cart, less)
  const account = await post('me')
  assert.equal(account.profile.budget, 5000)
  assert.equal(account.orders.length, 0)
  console.log('Web Non-veg and single restaurant budget approval passed')
  const quote = await post('preview_order', {})
  assert.equal(quote.receipt.total_paise, 40640)
  const placed = await post('confirm', {
    confirmation_id: quote.confirmation_id,
  })
  assert.ok(placed.order_id)
  await post('logout')
  await post('login', credentials)
  const familiar = await post('turn', { text: 'En usual order kaatu' })
  assert.equal(familiar.kind, 'suggest')
  assert.deepEqual(
    familiar.picks.map((d) => [
      d.id,
      d.recentOrders,
      d.total_paise,
      d.servings,
    ]),
    [['D2991', 1, 21320, 1]],
  )
  const after = await post('me')
  assert.deepEqual(after.cart.items, [])
  assert.equal(after.orders.length, 1)
  await post('profile', {
    version: after.cart.version,
    profile: { ...after.profile, allergens: ['peanut'] },
  })
  const blocked = await post('turn', { text: 'Reorder my last order' })
  assert.ok(!blocked.picks?.length)
  const blockedSaved = await post('refreshDish', {
    ...saved,
    version: (await post('me')).cart.version,
  })
  assert.ok(!blockedSaved.picks?.length)
  assert.deepEqual((await post('me')).cart.items, [])
  const cancelled = await post('cancel_order', { order_id: placed.order_id })
  assert.equal(cancelled.status, 'CANCELLED')
  console.log(
    'Web Tanglish, checkout, returning account, current exclusions and cancellation passed',
  )
}
await post('logout')

if (minutes >= 600 && minutes < 1378) {
  await post('signup', {
    email: randomUUID() + '@example.test',
    password: 'Aa1!' + randomUUID(),
    profile: {
      ...profile,
      city: 'Bengaluru',
      budget: 1500,
      diet: 'all',
      allergens: [],
    },
  })
  const grouped = true
  const first = {
    restaurant_id: 'R001',
    dish_id: 'D0001',
    quantity: 1,
    grouped,
  }
  const second = {
    restaurant_id: 'R007',
    dish_id: 'D0151',
    quantity: 1,
    grouped,
  }
  const cart = await post('add_to_cart', first)
  const saved = await post('refreshDish', {
    name: 'Rasmalai',
    restaurant: 'Dosa Junction 7',
    servings: 1,
    version: cart.version,
  })
  assert.ok(saved.picks.some((d) => d.id === second.dish_id))
  const both = await post('add_to_cart', second)
  assert.equal(both.total_paise, 55555)
  assert.equal(both.deliveries.length, 2)
  assert.deepEqual((await post('me')).basket.items, both.items)
  const edited = await post('quantity', {
    ...second,
    quantity: 2,
    version: both.version,
  })
  assert.deepEqual(
    edited.items.map((d) => d.quantity),
    [1, 2],
  )
  const quote = await post('preview_order', { grouped })
  assert.equal(quote.receipt.total_paise, 71095)
  const order = await post('confirm', {
    confirmation_id: quote.confirmation_id,
  })
  assert.equal(order.receipt.deliveries.length, 2)
  const after = await post('me')
  assert.deepEqual(after.cart.items, [])
  assert.deepEqual(after.drafts, [])
  assert.equal(after.orders.length, 1)
  assert.equal(
    (await post('cancel_order', { order_id: order.order_id })).status,
    'CANCELLED',
  )
  await post('profile', {
    version: after.cart.version,
    profile: { city: 'Chennai', diet: 'nonveg', budget: 500, allergens: [] },
  })
  const biryani = await post('turn', { text: 'hyderabad biriyani under 300' })
  assert.ok(biryani.picks?.length)
  assert.ok(
    biryani.picks.every(
      (d) =>
        d.veg_type === 'nonveg' &&
        /biryani/i.test(d.name) &&
        d.total_paise < 30000,
    ),
  )
  const selected = biryani.picks[0]
  const refreshed = await post('refreshDish', {
    version: (await post('me')).cart.version,
    name: selected.name,
    restaurant: selected.r.name,
    servings: 1,
  })
  assert.ok(
    refreshed.picks.some(
      (d) => d.id === selected.id && d.total_paise === selected.total_paise,
    ),
  )
  console.log('Chennai non-veg biryani search and live price recheck passed')
  const spicy = await post('turn', {
    text: spicyRequest,
    subject: biryani.subject,
  })
  assert.equal(spicy.kind, 'suggest')
  checkSpicy(spicy, spicy.picks)
  const addition = await post('turn', { text: 'bro chicken biryani add pannu' })
  assert.equal(addition.kind, 'added')
  assert.equal(addition.message, '')
  assert.equal(addition.cart.items[0].id, addition.added.id)
  assert.equal(addition.cart.items[0].quantity, 1)
  const single = await post('me')
  assert.deepEqual(single.drafts, [])
  assert.deepEqual(single.cart.items, addition.cart.items)
  await post('reset', { version: addition.cart.version })
  console.log('Spicy Tanglish search and silent cart addition passed')
  await post('logout')
  console.log(
    'Saved dish refresh, combined checkout, quantities and cancellation passed',
  )
}
