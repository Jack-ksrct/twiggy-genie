import { connect, rest } from '../../frontend/app/api/genie/client.mjs'
import assert from 'node:assert/strict'
const login = async () =>
  'Bearer ' +
  (
    await rest(
      '/api/eval/token',
      'POST',
      { city: 'Mumbai', diet: 'veg', lat: 19.076, lng: 72.8777 },
      '',
    )
  ).token
const authorization = await login()
const endpoint = new URL(
  '/mcp',
  process.env.TWIGGY_API || 'http://127.0.0.1:8000',
)
const stream = await fetch(endpoint, {
  headers: { authorization, accept: 'text/event-stream' },
  redirect: 'error',
  signal: AbortSignal.timeout(15000),
})
assert.equal(stream.status, 405)
assert.equal(stream.headers.get('allow'), 'POST')
await stream.body?.cancel()
console.log('Optional MCP notification stream closed immediately')
const c = await connect(authorization)
const tools = (await c.listTools()).tools
console.log(tools.map((t) => t.name))
assert.equal(tools.length, 8)
const call = async (name, args = {}) => {
  const r = await c.callTool({ name, arguments: args })
  if (r.isError) throw Error(r.content[0].text)
  return r.structuredContent ?? JSON.parse(r.content[0].text)
}
const [r, second] = (await call('search_restaurants')).restaurants
if (!r) {
  await c.close()
  if (process.argv.includes('--discovery-only-if-closed')) {
    console.log(
      'No open kitchens. Gateway discovery passed. Checkout runs on the fixed clock.',
    )
    process.exit(0)
  }
  throw Error(
    'No eligible restaurant is currently open. Use the evaluation server for a fixed 19:00 IST clock.',
  )
}
const d = (await call('get_menu', { restaurant_id: r.id })).dishes[0]
await call('add_to_cart', { restaurant_id: r.id, dish_id: d.id, quantity: 1 })
const { confirmation_id } = await call('preview_order')
const other = await connect(await login())
assert.ok(
  (
    await other.callTool({
      name: 'place_order',
      arguments: { confirmation_id },
    })
  ).isError,
)
await other.close()
const { order_id } = await call('place_order', { confirmation_id })
assert.ok(order_id)
assert.equal(
  (await call('place_order', { confirmation_id })).order_id,
  order_id,
)
assert.equal((await call('track_order', { order_id })).status, 'PLACED')
assert.equal((await call('cancel_order', { order_id })).status, 'CANCELLED')
assert.equal((await call('view_cart')).items.length, 0)
if (second) {
  const menu = await call('get_menu', { restaurant_id: second.id })
  const item = menu.dishes.reduce((a, b) => (a.price <= b.price ? a : b))
  const firstLine = { restaurant_id: r.id, dish_id: d.id, quantity: 1 }
  const secondLine = { restaurant_id: second.id, dish_id: item.id, quantity: 1 }
  const first = await call('add_to_cart', firstLine)
  await assert.rejects(call('add_to_cart', secondLine), /ONE_RESTAURANT_ONLY/)
  assert.deepEqual(await call('view_cart'), first)

  // Opt in only once. Clients may omit options or send schema defaults later.
  const both = await call('add_to_cart', { ...secondLine, grouped: true })
  assert.equal(both.items.length, 2)
  assert.equal(both.delivery_paise, 4000)
  assert.equal(both.total_paise, d.total_paise + item.total_paise)
  const preview = await call('preview_order')
  assert.equal(preview.receipt.total_paise, both.total_paise)
  assert.deepEqual(preview.receipt, both)
  assert.deepEqual(await call('view_cart'), both)
  assert.deepEqual(await call('view_cart', { grouped: false }), both)

  const updated = await call('add_to_cart', secondLine)
  assert.deepEqual(
    updated.items.map((line) => line.quantity),
    [1, 2],
  )
  assert.equal(updated.total_paise, both.total_paise + item.price * 105)
  await assert.rejects(
    call('place_order', { confirmation_id: preview.confirmation_id }),
    /PREVIEW_REQUIRED/,
  )
  const quote = await call('preview_order', {
    grouped: false,
    version: updated.version,
  })
  assert.equal(quote.grouped, true)
  assert.deepEqual(quote.receipt, updated)
  const placed = await call('place_order', {
    confirmation_id: quote.confirmation_id,
  })
  assert.deepEqual(placed.receipt, updated)
  assert.equal(
    (await call('cancel_order', { order_id: placed.order_id })).status,
    'CANCELLED',
  )
  assert.equal((await call('view_cart', { grouped: true })).items.length, 0)
  console.log(
    'MCP combined add, default preview, edit, stale quote, checkout and cancellation passed',
  )
} else if (!process.argv.includes('--discovery-only-if-closed')) {
  throw Error('Two open kitchens are required to verify combined checkout')
}
await c.close()
console.log('MCP smoke passed')
