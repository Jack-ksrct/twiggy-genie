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
const r = (await call('search_restaurants')).restaurants[0]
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
await c.close()
console.log('MCP smoke passed')
