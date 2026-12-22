// Real Qwen and MCP, isolated database, fixed 19:00 restaurant clock.
import assert from 'node:assert/strict'
import { runTurn, invoke } from './app/api/genie/planner.mjs'
import { rest, connect } from './app/api/genie/client.mjs'
import { line } from './app/agent.mjs'

if (process.env.TWIGGY_API !== 'http://127.0.0.1:8011')
  throw Error('Use only the isolated evaluation API')
const auth =
  'Bearer ' +
  (
    await rest(
      '/api/guest',
      'POST',
      {
        city: 'Chennai',
        budget: 5000,
        diet: 'all',
        allergens: [],
      },
      '',
    )
  ).token
const state = () => rest('/api/me', 'GET', undefined, auth)
const client = await connect(auth, true)
try {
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
} finally {
  await client.close()
}
