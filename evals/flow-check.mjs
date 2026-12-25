import { login } from './eval-controls.mjs'
// Real Qwen and MCP, isolated database, fixed 19:00 restaurant clock.
import assert from 'node:assert/strict'
import {
  runTurn,
  invoke,
  refreshDish,
} from '../frontend/app/api/genie/planner.mjs'
import { rest, connect } from '../frontend/app/api/genie/client.mjs'
import { line } from '../frontend/app/agent.mjs'

if (process.env.TWIGGY_API !== 'http://127.0.0.1:8011')
  throw Error('Use only the isolated evaluation API')
const auth = await login({
  city: 'Chennai',
  budget: 5000,
  diet: 'all',
  allergens: [],
})
const state = () => rest('/api/me', 'GET', undefined, auth)
const client = await connect(auth, true)
try {
  const mixedAuth = await login({
    city: 'Chennai',
    diet: 'nonveg',
    budget: 1000,
  })
  await runTurn(mixedAuth, 'Show me food within 1000')
  const casual = await runTurn(
    mixedAuth,
    'bro karamana sapadu oru 500 kulla suggest pannu bro',
  )
  assert.equal(casual.kind, 'suggest')
  assert.equal(casual.limits.cap, 50000)
  assert.ok(casual.picks.length > 0)
  assert.ok(
    casual.picks.every(
      (d) =>
        d.spice_level >= 4 &&
        d.total_paise <= 50000 &&
        d.total_paise === d.price * 105 + 2000 &&
        d.veg_type === 'nonveg',
    ),
  )
  const biryani = await runTurn(mixedAuth, 'chicken biriyani venum')
  assert.equal(biryani.kind, 'suggest')
  const hotter = await runTurn(
    mixedAuth,
    'innum konjam spicy ah',
    undefined,
    undefined,
    biryani.subject,
  )
  assert.equal(hotter.kind, 'suggest')
  assert.ok(
    hotter.picks.length &&
      hotter.picks.every(
        (d) =>
          d.spice_level === 5 &&
          /chicken biryani/i.test(d.name) &&
          d.total_paise <= 50000,
      ),
  )
  const cartAdd = await runTurn(mixedAuth, 'bro chicken biryani add pannu')
  assert.equal(cartAdd.kind, 'added')
  assert.equal(cartAdd.cart.items.length, 1)
  assert.equal(cartAdd.cart.items[0].quantity, 1)
  assert.match(cartAdd.cart.items[0].name, /chicken biryani/i)
  assert.equal(cartAdd.message, '')
  assert.equal(cartAdd.quote, undefined)
  assert.equal(
    (await rest('/api/me', 'GET', undefined, mixedAuth)).orders.length,
    0,
  )
  const quantityAuth = await login({
    city: 'Chennai',
    diet: 'nonveg',
    budget: 1500,
  })
  const two = await runTurn(quantityAuth, 'rendu chicken biriyani add pannu')
  assert.equal(two.cart.items[0].quantity, 2)
  assert.equal(two.cart.total_paise, two.cart.items[0].price * 210 + 2000)
  console.log(
    'Tanglish ₹500 search, spicier follow-up, named addition and two servings passed',
  )
  for (const amount of [300, 500]) {
    const turn = await runTurn(
      auth,
      'bro suggest me something to eat under ' + amount,
    )
    assert.equal(turn.kind, 'suggest')
    assert.ok(
      turn.picks.length &&
        turn.picks.every((d) => d.total_paise < amount * 100),
    )
    assert.equal(turn.previews, undefined)
    assert.deepEqual((await state()).cart.items, [])
  }
  console.log('Chennai casual searches under ₹300 and ₹500 passed')
  const mixed = await runTurn(
    auth,
    'My budget is 5k, suggest spicy food under ₹300',
  )
  assert.equal(mixed.kind, 'suggest')
  assert.equal(mixed.limits.cap, 29999)
  assert.ok(
    mixed.picks.length &&
      mixed.picks.every((d) => d.total_paise < 30000 && d.spice_level >= 4),
  )
  const selected = mixed.picks[0]
  const before = await state()
  const args = { ...line(selected, 1), version: before.cart.version }
  const cart = await invoke(client, 'add_to_cart', args)
  await assert.rejects(invoke(client, 'add_to_cart', args), /STALE_CART/)
  await assert.rejects(
    invoke(client, 'preview_order', { version: args.version }),
    /STALE_CART/,
  )
  const mild = await runTurn(auth, 'suggest mild food')
  assert.ok(mild.picks?.length && mild.picks.every((d) => d.spice_level <= 2))
  const after = await state()
  assert.deepEqual(after.cart.items, cart.items)
  const quote = await invoke(client, 'preview_order', {
    version: after.cart.version,
  })
  assert.equal(quote.receipt.total_paise, cart.total_paise)
  const cleared = await rest(
    '/api/limits/clear',
    'POST',
    { version: after.cart.version },
    auth,
  )
  assert.equal(cleared.limits.cap, undefined)
  assert.equal(cleared.limits.spice, undefined)
  await assert.rejects(
    rest(
      '/api/approve',
      'POST',
      { confirmation_id: quote.confirmation_id },
      auth,
    ),
    /PREVIEW_REQUIRED/,
  )
  await rest('/api/chat/reset', 'POST', { version: cleared.cart.version }, auth)
  const named = await runTurn(
    auth,
    'Show egg fried rice from Urban Point 120 under ₹300',
  )
  assert.ok(
    named.picks?.length &&
      named.picks.every(
        (d) =>
          d.restaurant_id === 'R120' &&
          d.veg_type === 'egg' &&
          d.total_paise < 30000,
      ),
  )
  const choice = await runTurn(auth, 'Show non-veg food under ₹500')
  assert.ok(
    choice.picks?.length && choice.picks.every((d) => d.veg_type === 'nonveg'),
  )
  const conflict = await runTurn(auth, 'Show vegetarian food')
  assert.equal(conflict.kind, 'clarify')
  assert.equal(conflict.followUp, 'Edit preferences')
  const last = await state()
  assert.equal(last.limits.diet, 'nonveg')
  assert.equal(last.profile.budget, 5000)
  assert.deepEqual(last.orders, [])
  assert.deepEqual(last.cart.items, [])
  console.log('Multi-turn menu, filters, stale tabs and consent checks passed')
  const reset = await rest(
    '/api/chat/reset',
    'POST',
    { version: last.cart.version },
    auth,
  )
  const first = await invoke(client, 'add_to_cart', {
    restaurant_id: 'R120',
    dish_id: 'D2991',
    quantity: 2,
    version: reset.cart.version,
  })
  const pair = await invoke(client, 'add_to_cart', {
    restaurant_id: 'R120',
    dish_id: 'D2990',
    quantity: 1,
    version: first.version,
  })
  const readLines = (bill) => bill.items.map((d) => [d.id, d.quantity])
  assert.deepEqual(readLines(pair), [
    ['D2991', 2],
    ['D2990', 1],
  ])
  const patch = {
    restaurant_id: 'R120',
    dish_id: 'D2991',
    quantity: 3,
    version: pair.version,
  }
  const changed = await rest('/api/cart', 'PATCH', patch, auth)
  await assert.rejects(rest('/api/cart', 'PATCH', patch, auth), /STALE_CART/)
  assert.deepEqual(readLines(changed), [
    ['D2991', 3],
    ['D2990', 1],
  ])
  assert.equal(changed.total_paise, 79280)
  const again = await invoke(client, 'add_to_cart', {
    restaurant_id: 'R120',
    dish_id: 'D2991',
    quantity: 1,
    version: changed.version,
  })
  const revised = await rest(
    '/api/cart',
    'PATCH',
    { ...patch, version: again.version, quantity: 2 },
    auth,
  )
  assert.deepEqual(readLines(revised), readLines(pair))
  const preview = await invoke(client, 'preview_order', {
    version: revised.version,
  })
  assert.deepEqual(readLines(preview.receipt), readLines(pair))
  assert.equal(preview.receipt.total_paise, 59960)
  const removed = await rest(
    '/api/cart',
    'PATCH',
    { ...patch, version: revised.version, quantity: 0 },
    auth,
  )
  assert.deepEqual(readLines(removed), [['D2990', 1]])
  await assert.rejects(
    rest(
      '/api/approve',
      'POST',
      { confirmation_id: preview.confirmation_id },
      auth,
    ),
    /PREVIEW_REQUIRED/,
  )
  assert.deepEqual((await state()).orders, [])
  console.log(
    'Two-item cart, repeat add, quantity, review and removal checks passed',
  )
  const finish = async () => {
    const q = await invoke(client, 'preview_order', {})
    const body = { confirmation_id: q.confirmation_id }
    await rest('/api/approve', 'POST', body, auth)
    return invoke(client, 'place_order', body)
  }
  const placed = await finish()
  const repeat = await runTurn(auth, 'En usual order kaatu')
  assert.equal(repeat.kind, 'suggest')
  assert.deepEqual(
    repeat.picks.map((d) => [d.id, d.recentOrders, d.total_paise]),
    [['D2990', 1, 21320]],
  )
  assert.deepEqual((await state()).cart.items, [])
  await invoke(client, 'cancel_order', { order_id: placed.order_id })
  assert.equal((await runTurn(auth, 'my usual')).kind, 'clarify')
  await invoke(client, 'add_to_cart', {
    restaurant_id: 'R120',
    dish_id: 'D2991',
    quantity: 2,
  })
  await finish()
  const familiar = await runTurn(
    auth,
    'Enakku 300 rs kulla kaarama edhavadhu sollu',
  )
  assert.equal(familiar.kind, 'suggest')
  assert.equal(familiar.limits.cap, 30000)
  assert.equal(familiar.picks[0].id, 'D2991')
  assert.equal(familiar.picks[0].total_paise, 21320)
  assert.equal(familiar.picks[0].servings, 1)
  assert.ok(
    familiar.picks.every((d) => d.spice_level >= 4 && d.total_paise <= 30000),
  )
  const guarded = await runTurn(auth, 'En usual kaatu, verkadalai vendam')
  assert.ok(!guarded.picks?.length)
  assert.ok(guarded.limits.avoid.includes('peanut'))
  const fresh = await state()
  assert.deepEqual(fresh.cart.items, [])
  assert.equal(fresh.orders.length, 2)
  const other = await login({
    city: 'Chennai',
    budget: 5000,
    diet: 'all',
    allergens: [],
  })
  const isolated = await runTurn(other, 'order my usual')
  assert.equal(isolated.kind, 'clarify')
  assert.equal(isolated.picks, undefined)
  console.log(
    'Tanglish, personalization, cancellation, new exclusions and account isolation passed',
  )
  const bhaji = {
    name: 'Pav Bhaji (Large)',
    restaurant: 'Royal Darbar 61',
    servings: 1,
    version: 0,
  }
  const bengaluru = await login({
    city: 'Bengaluru',
    diet: 'veg',
    budget: 500,
    allergens: [],
  })
  const old = await refreshDish(bengaluru, { ...bhaji, total_paise: 1 })
  assert.equal(old.picks[0].r.open_hours, '10:00-23:00')
  assert.deepEqual(
    old.picks.map((d) => [d.id, d.total_paise]),
    [['D1511', 13970]],
  )
  const rice = await refreshDish(bengaluru, {
    ...bhaji,
    name: 'Schezwan Fried Rice',
    restaurant: 'Royal Co 19',
  })
  assert.deepEqual(rice.picks.map((d) => d.id).sort(), [
    'D0452',
    'D0453',
    'D0455',
  ])
  assert.ok(!(await refreshDish(bengaluru, { ...bhaji, servings: 5 })).picks)
  assert.ok(
    !(await refreshDish(bengaluru, { ...bhaji, restaurant: 'Royal Co 19' }))
      .picks,
  )
  await assert.rejects(
    refreshDish(bengaluru, { ...bhaji, version: 2 }),
    /STALE_CART/,
  )
  assert.deepEqual(
    (await rest('/api/me', 'GET', undefined, bengaluru)).cart.items,
    [],
  )
  const restricted = await refreshDish(auth, {
    name: 'Kung Pao Chicken (Large)',
    restaurant: 'Urban Point 120',
    servings: 1,
    version: fresh.cart.version,
  })
  assert.ok(!restricted.picks)
  console.log(
    'Historic menu, price recalculation, duplicate names, restrictions and unchanged cart passed',
  )
} finally {
  await client.close()
}
