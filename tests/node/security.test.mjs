import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  budgetDecision,
  deliveryGroups,
  matchingOffer,
  serviceHours,
  capLabel,
  foodQuery,
  foodTerms,
  resolveSelection,
  servingOffer,
  latestPick,
  orderStatus,
  withQuantity,
  exclusionClarification,
  mealPreferences,
  openSession,
  parse,
  rank,
} from '../../frontend/app/agent.mjs'
import { runTurn } from '../../frontend/app/api/genie/planner.mjs'
import {
  normalizeRequest,
  selectionRequest,
  isTanglish,
} from '../../frontend/app/language.mjs'
import { passwordChecks } from '../../frontend/app/password.mjs'
import { preferences } from '../../frontend/app/api/genie/preferences.mjs'
import {
  historicalMessages,
  transcriptEntry,
  resumeThread,
  retireMenu,
  savedDishes,
  rememberThread,
} from '../../frontend/app/chat-history.mjs'

test('a saved dish can be added only on one exact refreshed offer', () => {
  assert.equal(normalizeRequest('hyderabad biriyani'), 'hyderabadi biryani')
  const saved = {
    name: 'Chicken Biryani',
    restaurant: 'Royal',
    servings: 1,
    previousPrice: '₹259.40',
  }
  const live = {
    name: saved.name,
    id: 'D1',
    r: { name: saved.restaurant },
    servings: 1,
    total_paise: 25940,
  }
  assert.equal(matchingOffer([live], saved), live)
  const sameName = [{ ...live, id: 'D2' }, live]
  assert.equal(matchingOffer(sameName, { ...saved, id: 'D1' }), live)
  assert.equal(matchingOffer(sameName, saved), null)
  for (const picks of [
    undefined,
    [],
    [live, live],
    [{ ...live, total_paise: 25941 }],
    [{ ...live, servings: 2 }],
    [{ ...live, r: { name: 'Other' } }],
  ]) {
    assert.equal(matchingOffer(picks, saved), null)
  }
  assert.equal(matchingOffer([live], { ...saved, id: 'D2' }), null)
  assert.equal(
    matchingOffer([live], { ...saved, previousPrice: undefined }),
    null,
  )
})
test('combined basket charges each kitchen once and keeps per-dish quantities', () => {
  const a = { id: 'A', restaurant_id: 'R1', price: 100, quantity: 1 }
  const b = { id: 'B', restaurant_id: 'R2', price: 150, quantity: 1 }
  const c = { id: 'C', restaurant_id: 'R1', price: 80, quantity: 1 }
  const items = withQuantity([a, b, c], b, 2)
  const deliveries = [{ restaurant_id: 'R1' }, { restaurant_id: 'R2' }]
  const groups = deliveryGroups({ items, deliveries })
  assert.deepEqual(
    groups.map((g) => g.items.map((i) => [i.id, i.quantity])),
    [
      [
        ['A', 1],
        ['C', 1],
      ],
      [['B', 2]],
    ],
  )
  const filters = { cap: 29999, profile_budget_for: ['R1'] }
  const proposed = budgetDecision(items, { budget: 600 }, filters)
  assert.deepEqual(
    [proposed.delivery, proposed.total, proposed.hard],
    [4000, 54400, false],
  )
  filters.profile_budget_for.push('R2')
  assert.equal(budgetDecision(items, { budget: 600 }, filters), null)
  assert.equal(budgetDecision(items, { budget: 500 }, filters).hard, true)
})
test('restaurant cards use IST and handle both sides of midnight and closing', () => {
  const at = (hours, t) =>
    serviceHours(hours, Date.parse('2026-12-23T' + t + ':00+05:30'))
  const day = '10:00-23:00',
    night = '18:00-02:00'
  for (const [t, dayOpen, nightOpen] of [
    ['00:00', false, true],
    ['01:59', false, true],
    ['02:00', false, false],
    ['09:59', false, false],
    ['10:00', true, false],
    ['17:59', true, false],
    ['18:00', true, true],
    ['22:59', true, true],
    ['23:00', false, true],
  ]) {
    assert.equal(at(day, t).open, dayOpen)
    assert.equal(at(night, t).open, nightOpen)
  }
  assert.equal(at(day, '12:00').label, '10:00 AM – 11:00 PM IST')
  assert.equal(at(night, '23:00').label, '6:00 PM – 2:00 AM IST · Overnight')
  assert.equal(at(null, '18:01').open, false)
  assert.equal(at('09:00-25:00', '11:00'), null)
  const r = { name: 'Royal Darbar 61', open_hours: day }
  const pick = { name: 'Pav Bhaji (Large)', r, total_paise: 13970 }
  const snapshot = retireMenu({ text: 'Your picks', picks: [pick] })
  assert.equal(snapshot.hours[r.name], day)
  const restored = historicalMessages({
    messages: [transcriptEntry({ text: 'Picks', picks: [pick] })],
    hours: snapshot.hours,
  })
  assert.equal(restored[0].hours[r.name], day)
  assert.equal(restored[0].picks, undefined)
})

test('signup strength follows all five rules, including length and symbols', () => {
  assert.equal(passwordChecks('').strength, 'Weak')
  for (const [index, sample] of [
    'Ax3!',
    'abcd123!',
    'ABCD123!',
    'Abcdefg!',
    'Abcd123 ',
  ].entries()) {
    const result = passwordChecks(sample)
    assert.equal(result.valid, false)
    assert.equal(result.checks[index][1], false)
    assert.equal(result.strength, 'Medium')
  }
  for (const sample of ['Aa2#bcde', 'Abcde2!f', 'Éa2!xyzw']) {
    assert.ok(passwordChecks(sample).valid)
    assert.equal(passwordChecks(sample).strength, 'Strong')
  }
})

test('casual Tanglish keeps real dish keywords, spice and the new budget', () => {
  for (const phrase of [
    'bro karamana sapadu oru 500 kulla suggest pannu bro',
    'Bro, kaaramaana saapadu ₹500 kulla sollunga!',
    '500 kulla kaaramana saappadu venum',
    'suggest spicy food within 500',
  ]) {
    const t = normalizeRequest(phrase)
    const filters = parse(t, { cap: 100000 })
    assert.deepEqual(foodTerms(t), [])
    assert.equal(filters.cap, 50000)
    assert.equal(filters.spice, 1)
  }
  assert.ok(isTanglish('karamana sapadu'))
  assert.equal(parse(normalizeRequest('300 keela')).cap, 29999)
  assert.deepEqual(foodTerms(normalizeRequest('biryani venum')), ['biryani'])
  assert.equal(parse(normalizeRequest('veg mattum')).diet, 'veg')
  assert.equal(parse(normalizeRequest('non veg venum')).diet, 'nonveg')
  const rows = [
    {
      name: 'Rice',
      price: 160,
      estimated_minutes: 40,
      spice_level: 5,
      total_paise: 18800,
    },
    {
      name: 'Curry',
      price: 200,
      estimated_minutes: 20,
      spice_level: 4,
      total_paise: 23000,
    },
  ]
  assert.equal(
    rank(rows, normalizeRequest('seekiram varanum'), {})[0].name,
    'Curry',
  )
  assert.equal(
    rank(rows, normalizeRequest('cheap ah edhachu sollu'), {})[0].name,
    'Rice',
  )
  const hotter = normalizeRequest('innum konjam spicy ah')
  assert.deepEqual(rank(rows, hotter, parse(hotter)), [rows[0]])
})

test('relative quantities require one clear reference and never select a stale menu', async () => {
  const menu = {
    picks: [
      { id: 'a', name: 'Biryani', price: 200 },
      { id: 'b', name: 'Curry', price: 100 },
    ],
  }
  const selection = selectionRequest(normalizeRequest('idhula rendu add pannu'))
  assert.deepEqual(selection, { servings: 2 })
  assert.equal(resolveSelection(selection, menu, [], null), null)
  const selected = resolveSelection(selection, menu, [menu.picks[1]], 'b')
  assert.equal(selected.dish.id, 'b')
  assert.equal(selected.dish.servings, 2)
  assert.equal(selected.dish.total_paise, 23000)
  assert.equal(
    resolveSelection(selection, { picks: menu.picks.slice(0, 1) }, [], null)
      .dish.id,
    'a',
  )
  const second = selectionRequest('second', 2)
  const tapped = servingOffer(menu.picks[1], 2)
  assert.equal(tapped.total_paise, 23000)
  assert.deepEqual(resolveSelection(second, menu, [], null).dish, tapped)
  assert.equal(menu.picks[1].servings, undefined)
  assert.throws(
    () => resolveSelection({ servings: 100 }, menu, [], null),
    /QUANTITY_LIMIT/,
  )
  for (const text of ['bro add pannu', 'please add to my cart']) {
    const reply = await runTurn('', text)
    assert.equal(reply.kind, 'clarify')
    assert.deepEqual(reply.trace, [])
  }
  assert.equal(resolveSelection(second, { stale: true }, [], null), null)
  assert.equal(selectionRequest('first'), null)
  assert.equal(selectionRequest('add the second one').index, 1)
  assert.equal(
    normalizeRequest('bro chicken biryani add pannu'),
    'add chicken biryani',
  )
  assert.equal(
    normalizeRequest('rendu chicken biriyani add pannunga'),
    'add two chicken biryani',
  )
  assert.equal(selectionRequest(normalizeRequest('rendu add pannadha')), null)
})

test('Tanglish and Hinglish share the food, price, spice and ETA rules', () => {
  const meal = normalizeRequest('Enakku ₹300 kulla kaarama saapadu venum')
  assert.equal(parse(meal).cap, 30000)
  assert.equal(parse(meal).spice, 1)
  const mild = normalizeRequest(
    '30 nimishathula kaaram kammiya saivam dosai 250 ku keela',
  )
  assert.equal(parse(mild).eta, 30)
  assert.equal(parse(mild).spice, -1)
  assert.equal(parse(mild).diet, 'veg')
  assert.equal(parse(mild).cap, 24999)
  assert.match(mild, /\bdosa\b/)
  assert.equal(parse(normalizeRequest('30 mins kulla')).cap, undefined)
  assert.equal(
    parse(normalizeRequest('Mujhe kuch teekha 300 ke andar dikhao')).cap,
    29999,
  )
  assert.equal(normalizeRequest('First one add pannu'), 'add first')
  assert.equal(normalizeRequest('Rendu aaku'), 'make it two')
  assert.equal(normalizeRequest('En order enga irukku?'), 'track my order')
  assert.equal(normalizeRequest('Enaku saapda ethachum sollu'), 'suggest food')
  assert.equal(parse(normalizeRequest('₹1,000 kulla')).cap, 100000)
  assert.equal(parse(normalizeRequest('30 nimishathukkulla')).eta, 30)
  assert.equal(parse(normalizeRequest('30 nimishathukkulla')).cap, undefined)
})

test('Tanglish exclusions remain enforceable and unsupported ones ask first', async () => {
  const meal = normalizeRequest('Verkadalai illama saapadu, muttai vendam')
  assert.deepEqual(parse(meal).avoid.sort(), ['egg', 'peanut'])
  assert.equal(exclusionClarification(meal), null)
  for (const text of [
    'order pannadha',
    'add panna vendam',
    'order panna koodathu',
  ]) {
    const r = await runTurn('', text)
    assert.ok(['refuse', 'clarify'].includes(r.kind))
    assert.deepEqual(r.trace, [])
  }
  assert.equal((await runTurn('', 'Dosa sesame illama venum')).kind, 'refuse')
  assert.equal(
    (await runTurn('', 'Verkadalaiyum muttaiyum vendam')).kind,
    'refuse',
  )
  assert.deepEqual(parse(normalizeRequest('muttai illaama')).avoid, ['egg'])
  assert.ok(
    parse(normalizeRequest('peanut butter vendam')).avoid.includes('peanut'),
  )
})

test('order memory ranks by repeat purchases, then recency, and uses fresh dishes', () => {
  const dish = (id, restaurant_id = 'R1') => ({ id, restaurant_id, price: 199 })
  const order = (...ids) => ({
    status: 'DELIVERED',
    receipt: {
      items: ids.map((id) => ({ ...dish(id), price: 10, quantity: 6 })),
    },
  })
  const past = [
    { ...order('Z'), status: 'CANCELLED' },
    order('C', 'C'),
    order('B'),
    order('A'),
    order('A'),
  ]
  const live = [dish('Z'), dish('A', 'R2'), dish('B'), dish('C'), dish('A')]
  const memory = preferences(past, 'suggest food')
  assert.deepEqual(
    memory.rank(live, true).map((d) => d.id),
    ['A', 'C', 'B', 'Z', 'A'],
  )
  assert.deepEqual(
    memory.rank(live, false).map((d) => d.id),
    ['Z', 'A', 'B', 'C', 'A'],
  )
  const usual = preferences(past, 'show my usual')
  assert.equal(usual.query, '')
  assert.deepEqual(usual.rank(live, true), [
    { ...dish('A'), recentOrders: 2 },
    { ...dish('C'), recentOrders: 1 },
    { ...dish('B'), recentOrders: 1 },
  ])
  assert.deepEqual(preferences(past, 'order again').rank(live, true), [
    { ...dish('C'), recentOrders: 1 },
  ])
  assert.deepEqual(usual.rank([], true), [])
  assert.equal(preferences([], 'my usual').empty, true)
  assert.equal(
    preferences([...Array(10).fill(past[0]), order('A')], 'my usual').empty,
    true,
  )
  assert.equal(
    preferences(past, 'my usual from Spice House').query,
    'from Spice House',
  )
  assert.equal(preferences(past, 'reorder my last order').query, '')
  assert.equal(preferences(past, 'track my last order').requested, false)
  assert.equal(
    preferences(past, normalizeRequest('Ennoda previous order kaatu')).query,
    '',
  )
})

test('new searches leave earlier suggestions readable and inert', () => {
  const dish = { name: 'Dosa', r: { name: 'Demo House' }, total_paise: 22500 }
  for (const key of ['picks', 'previews']) {
    const message = { text: 'Menu', [key]: [dish], followUp: 'Add first' }
    const retired = retireMenu(message)
    assert.deepEqual(retired, {
      text: 'Menu',
      details: 'Dosa · Demo House · ₹225',
      stale: true,
    })
    assert.equal(retireMenu(retired), retired)
    assert.equal(latestPick([{ picks: [dish] }, retired], 0), undefined)
  }
})

test('restore reopens latest after login, honours tab selection and preserves a deliberate new chat', async (t) => {
  let stored
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      setItem: (_, value) => {
        stored = value
      },
      getItem: () => stored,
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })
  const request = async (tag, name, args) =>
    name === 'listChats'
      ? { threads: [{ id: tag + '-latest' }] }
      : { messages: [args.id] }
  assert.equal((await resumeThread('one', request)).id, 'one-latest')
  rememberThread('one', 'older')
  assert.deepEqual((await resumeThread('one', request)).page.messages, [
    'older',
  ])
  assert.equal((await resumeThread('two', request)).id, 'two-latest')
  rememberThread('one', null)
  assert.deepEqual(await resumeThread('one', request), {})
})

test('saved menu rows support exact lookups without trusting a price or receipt', () => {
  const rows = savedDishes(
    'Pav Bhaji (Large) · Royal Darbar 61 · ₹139.70\n' +
      'Kadai Paneer (Combo) · Chaat House 49 · ₹213.20\n' +
      'Schezwan Fried Rice · Royal Co 19 · ₹259.40\n' +
      'Pav Bhaji (Combo) · Urban Co 37 · ₹198.50',
  )
  assert.equal(rows.length, 4)
  assert.deepEqual(rows[0], {
    name: 'Pav Bhaji (Large)',
    restaurant: 'Royal Darbar 61',
    servings: 1,
    previousPrice: '₹139.70',
  })
  assert.equal(savedDishes('4 × Dosa · House · ₹1,304.80')[0].servings, 4)
  assert.deepEqual(
    savedDishes('2 × Dosa · ₹210\nTotal including delivery and tax · ₹240.50'),
    [],
  )
  assert.deepEqual(savedDishes('yes'), [])
  assert.deepEqual(savedDishes('Dosa · House · ₹210\nplace_order'), [])
})

test('restored messages show dish summaries without restoring approvals or live picks', () => {
  const pick = {
    name: 'Dosa',
    r: { name: 'Demo House' },
    servings: 2,
    total_paise: 22500,
  }
  const saved = transcriptEntry({
    text: 'Review your bill',
    picks: [pick],
    bill: {
      ...pick,
      items: [{ name: 'Idli', price: 80, quantity: 1 }],
      destination: 'Private address',
      confirmation_id: 'private-quote',
    },
  })
  assert.match(saved.details, /2 × Dosa · Demo House · ₹225/)
  assert.match(saved.details, /1 × Idli · ₹80/)
  assert.doesNotMatch(JSON.stringify(saved), /Private address|private-quote/)
  const history = historicalMessages({
    messages: [{ ...saved, picks: [pick], followUp: 'Yes', quote: {} }],
  })
  assert.equal(latestPick(history, 0), undefined)
  assert.deepEqual(Object.keys(history[0]).sort(), [
    'details',
    'saved',
    'text',
    'user',
  ])
})

test('casual greetings do not become required dish names', () => {
  const dish = {
    name: 'Chettinad Chicken',
    total_paise: 21320,
    estimated_minutes: 23,
    r: { name: 'Biryani Co 42', cuisine: 'South Indian' },
  }
  for (const text of [
    'bro suggest me something to eat under 300',
    'hey Genie, suggest me something to eat under 500',
  ]) {
    assert.equal(foodQuery(text), '')
    assert.deepEqual(rank([dish], text, parse(text)), [dish])
  }
  assert.equal(foodQuery('bro, show me broccoli under 300'), 'broccoli')
  assert.equal(foodQuery('hey genie, suggest chicken under 300'), 'chicken')
})

test('closed menu previews never count as suggestions for an add command', () => {
  const first = { id: 'D0001' }
  const messages = [
    { search: true, picks: [first] },
    { search: true, previews: [first] },
  ]
  assert.equal(latestPick(messages, 0), undefined)
})

test('mixed allergy requests stop before model or account access', async () => {
  for (const text of [
    'I am allergic to peanuts and sesame',
    'avoid sesame, dairy',
    'sesame-free and without eggs',
  ]) {
    const result = await runTurn('', text)
    assert.equal(result.kind, 'refuse')
    assert.deepEqual(result.trace, [])
    assert.equal(result.message, exclusionClarification(text))
  }
  assert.equal(
    exclusionClarification('I am allergic to peanuts and dairy'),
    null,
  )
  for (const text of [
    'jain food, gluten free',
    'a vegetarian dinner without dairy under 350',
    'no peanuts, I am vegetarian',
  ])
    assert.equal(exclusionClarification(text), null)
  assert.deepEqual(parse('I am allergic to peanuts and dairy', {}).avoid, [
    'peanut',
    'dairy',
  ])
})

test('hosted gateway rejects missing or insecure public origin at startup', () => {
  const gateway = fileURLToPath(
    new URL('../../runtime/gateway.mjs', import.meta.url),
  )
  for (const [secure, origin] of [
    ['1', ''],
    ['1', 'http://example.test'],
    ['0', ''],
  ]) {
    const result = spawnSync(process.execPath, [gateway], {
      env: {
        ...process.env,
        PORT: '0',
        BIND_HOST: '0.0.0.0',
        COOKIE_SECURE: secure,
        PUBLIC_ORIGIN: origin,
      },
      timeout: 3000,
      encoding: 'utf8',
    })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Hosted gateway requires/)
  }
})

// Keep this suite entirely on the local gateway. No external hosts or real accounts.
const origin = 'http://127.0.0.1:8080'
// In the image, simulate the Origin sent by the TLS-terminating host.
const secure = process.env.COOKIE_SECURE === '1'
const browserOrigin = secure ? 'https://127.0.0.1:8080' : origin

test('opening the home page never creates a guest and only restores a signed-in user', async () => {
  const request = async (_, name) => {
    assert.equal(name, 'session')
    throw Error('Unauthorized')
  }
  assert.deepEqual(
    await Promise.all([openSession(request), openSession(request)]),
    [null, null],
  )
  assert.equal(await openSession(async () => null), null)
  assert.equal(
    await openSession(async () => ({
      sessionTag: 'old',
      email: null,
      sessionSeconds: 60,
    })),
    null,
  )
  assert.deepEqual(
    await openSession(async () => ({ legacyTag: 'old', profile: {} })),
    { legacyTag: 'old' },
  )
  const me = {
    sessionTag: 'current',
    email: 'user@example.test',
    sessionSeconds: 60,
  }
  assert.deepEqual(await openSession(async () => me), me)
  assert.equal(
    await openSession(async () => ({ ...me, sessionSeconds: 0 })),
    null,
  )
  await assert.rejects(
    openSession(async () => {
      throw Error('Offline')
    }),
    /Offline/,
  )
})

function register(profile) {
  return send({
    name: 'signup',
    args: {
      email: randomUUID() + '@example.test',
      password: 'Aa1!' + randomUUID(),
      profile,
    },
  })
}

function send(body, headers = {}) {
  return fetch(origin + '/api/genie', {
    method: 'POST',
    redirect: 'error',
    headers: {
      origin: browserOrigin,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

test('the public home page shows sign-in without a chat screen and cannot be framed', async () => {
  const res = await fetch(origin)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  if (secure)
    assert.match(
      res.headers.get('strict-transport-security'),
      /max-age=31536000/,
    )
  assert.match(res.headers.get('cache-control'), /no-store/)
  assert.match(
    res.headers.get('content-security-policy'),
    /frame-ancestors 'none'/,
  )
  assert.equal(res.headers.get('x-powered-by'), null)
  const html = await res.text()
  assert.match(html, /Sign in to Genie/)
  assert.match(html, /Create account/)
  assert.doesNotMatch(html, /Genie chat|class="composer"|New chat|Your cart/)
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

test('anonymous browser requests cannot create guests, use Genie or access account data', async () => {
  const session = await send({ name: 'session' })
  assert.equal(session.status, 200)
  assert.equal(await session.json(), null)
  assert.equal(session.headers.has('set-cookie'), false)
  for (const name of [
    'guest',
    'me',
    'checkSession',
    'turn',
    'discover',
    'listChats',
    'readChat',
    'appendChat',
    'deleteChat',
    'view_cart',
    'profile',
    'confirm',
  ]) {
    const response = await send({
      name,
      args: { city: 'Delhi', diet: 'veg', version: 0, text: 'vegan' },
    })
    assert.equal(response.status, 401, name)
    assert.match(response.headers.get('cache-control'), /no-store/)
    assert.equal(response.headers.has('set-cookie'), false)
  }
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
  assert.equal(
    (
      await fetch(origin + '/api/genie', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).status,
    403,
  )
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

test('a signed-in session remains server-managed and is revoked at logout', async () => {
  const response = await register({ city: 'Pune', diet: 'veg' })
  assert.equal(response.status, 200)
  const account = await response.json()
  assert.equal(account.token, undefined)
  assert.ok(account.sessionTag)
  const issued = response.headers.get('set-cookie')
  assert.ok(issued.includes('HttpOnly') && /samesite=strict/i.test(issued))
  if (secure) {
    assert.match(issued, /^__Host-twiggy_session=/)
    assert.match(issued, /;\s*Secure/i)
    assert.doesNotMatch(issued, /Domain=/i)
  }
  const auth = {
    cookie: issued.split(';')[0],
    'x-twiggy-session': account.sessionTag,
  }
  assert.equal((await send({ name: 'me' }, auth)).status, 200)
  const restored = await (
    await send({ name: 'session' }, { cookie: auth.cookie })
  ).json()
  assert.equal(restored.email, account.email)
  assert.ok(restored.sessionSeconds > 0 && restored.sessionSeconds <= 43200)
  assert.equal((await send({ name: 'checkSession' }, auth)).status, 200)
  assert.equal((await send({ name: 'logout' }, auth)).status, 200)
  assert.equal((await send({ name: 'me' }, auth)).status, 401)
  for (const name of ['turn', 'discover', 'listChats', 'checkSession']) {
    const stale = await send(
      { name, args: { text: 'vegan', version: 0 } },
      auth,
    )
    assert.equal(stale.status, 401, name)
    assert.doesNotMatch(stale.headers.get('content-type'), /ndjson/)
  }
})

test('web changes need the matching tab and guest registration is gone', async () => {
  assert.equal((await fetch(origin + '/api/guest')).status, 404)
  const res = await register({ city: 'Delhi', diet: 'veg' })
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const { sessionTag } = await res.json()
  const auth = { cookie, 'x-twiggy-session': sessionTag }
  assert.equal((await send({ name: 'logout' }, { cookie })).status, 409)
  const stale = await send(
    { name: 'profile', args: { city: 'Pune', diet: 'nonveg' } },
    { cookie, 'x-twiggy-session': 'stale' },
  )
  assert.equal(stale.status, 409)
  assert.equal(stale.headers.has('set-cookie'), false)
  assert.equal(
    (await (await send({ name: 'me' }, auth)).json()).profile.city,
    'Delhi',
  )
  assert.equal((await send({ name: 'logout' }, auth)).status, 200)
})

test('foreign browser origins are denied on both public MCP routes', async () => {
  for (const path of ['/api/eval/token', '/mcp']) {
    const res = await fetch(origin + path, {
      method: 'POST',
      headers: { origin: 'https://example.test' },
    })
    assert.equal(res.status, 403)
    assert.match(res.headers.get('cache-control'), /no-store/)
  }
})

test('the preferences form retains dietary restrictions from chat and profile', () => {
  const base = { diet: 'veg', allergens: ['peanut'] }
  assert.deepEqual(
    mealPreferences(base, { diet: 'jain', avoid: ['peanut', 'soy'] }),
    { diet: 'jain', allergens: ['peanut', 'soy'] },
  )
  assert.deepEqual(mealPreferences(base, { diet: 'nonveg' }), base)
})

test('a stale restaurant switch, edit or reset cannot overwrite updated preferences', async () => {
  const res = await register({ city: 'Delhi', diet: 'veg' })
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const { sessionTag, cart, profile } = await res.json()
  const auth = { cookie, 'x-twiggy-session': sessionTag }
  const version = cart.version
  const result = await send(
    {
      name: 'profile',
      args: { version, profile: { ...profile, diet: 'jain' } },
    },
    auth,
  )
  assert.equal(result.status, 200)
  const saved = await result.json()
  assert.equal(saved.profile.diet, 'jain')
  for (const [name, args] of [
    ['draft', { version, restaurant_id: 'R001' }],
    ['edit', { version, items: [] }],
    ['reset', { version }],
    ['profile', { version, profile }],
  ]) {
    const stale = await send({ name, args }, auth)
    assert.equal((await stale.json()).error, 'STALE_CART')
    assert.equal((await send({ name, args }, { cookie })).status, 409)
  }
  const me = await (await send({ name: 'me' }, auth)).json()
  assert.equal(me.profile.diet, 'jain')
  assert.equal(me.cart.version, saved.cart.version)
  assert.equal((await send({ name: 'logout' }, auth)).status, 200)
})

test('a streamed body is checked before being sent upstream', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(32768))
      controller.enqueue(new Uint8Array(32769))
      controller.close()
    },
  })
  const res = await fetch(origin + '/api/genie', {
    method: 'POST',
    headers: { origin: browserOrigin, 'content-type': 'application/json' },
    body,
    duplex: 'half',
  })
  assert.equal(res.status, 413)
})

test('request parsing keeps nut exclusions, decimal budgets and time separate', () => {
  assert.deepEqual(parse('paneer, no nuts', {}).avoid.sort(), [
    'peanut',
    'tree_nut',
  ])
  assert.deepEqual(parse('no tree nuts', {}).avoid, ['tree_nut'])
  assert.deepEqual(parse('without milk', { avoid: ['peanut'] }).avoid, [
    'peanut',
    'dairy',
  ])
  assert.equal(parse('under ₹2,000.50', {}).cap, 200049)
  assert.equal(parse('within 30 minutes', { cap: 29999 }).cap, 29999)
})

test('the profile maximum and strict search price stay distinct', () => {
  const profile = { budget: 5000 }
  const filters = parse('suggest foods under ₹300', {})
  assert.equal(capLabel(filters.cap), 'under ₹300')
  assert.equal(parse('budget 5k', {}).cap, 500000)
  const dish = { restaurant_id: 'R120', price: 184, quantity: 1 }
  assert.equal(budgetDecision([dish], profile, filters), null)
  dish.quantity = 2
  const warning = budgetDecision([dish], profile, filters)
  assert.equal(warning.total, 40640)
  assert.equal(warning.hard, false)
  const approved = { ...filters, profile_budget_for: ['R120'] }
  assert.equal(budgetDecision([dish], profile, approved), null)
  assert.equal(budgetDecision([dish], { budget: 400 }, approved).hard, true)
  assert.equal(
    budgetDecision([{ ...dish, restaurant_id: 'R060' }], profile, approved)
      .total,
    40640,
  )
})

test('nonveg search text is a diet filter, not a dish name', () => {
  const text = 'suggest nonveg foods under 300'
  const rows = ['veg', 'egg', 'nonveg'].map((veg_type) => ({
    veg_type,
    name: 'Example',
    allergens: [],
    total_paise: 21320,
    estimated_minutes: 27,
  }))
  assert.deepEqual(
    rank(rows, text, parse(text, {})).map((d) => d.veg_type),
    ['nonveg'],
  )
})

test('a combined budget and search uses the stricter amount including paise', () => {
  for (const t of [
    'my budget is 5k, suggest food under ₹300',
    'show meals under Rs. 300, budget 5000',
    'under INR 300.00 in 30 minutes',
  ])
    assert.equal(parse(t).cap, 29999, t)
  assert.equal(parse('within ₹300').cap, 30000)
  assert.equal(parse('less than ₹2,000.50').cap, 200049)
  assert.equal(parse('under 30 mins', { cap: 50000 }).cap, 50000)
  assert.equal(parse('under 30 mins').eta, 29)
  assert.equal(parse('within an hour').eta, 60)
  assert.equal(parse('within 1 hour and under 250').cap, 24999)
})

test('searching for egg dishes or eggetarian meals does not return meat', () => {
  const rows = ['Egg Biryani', 'Chicken Biryani', 'Veg Dum Biryani'].map(
    (name, i) => ({
      name,
      veg_type: ['egg', 'nonveg', 'veg'][i],
      allergens: i ? [] : ['egg'],
      total_paise: 21100,
      estimated_minutes: 25,
      r: { name: 'Test', cuisine: 'Indian' },
    }),
  )
  assert.deepEqual(rank(rows, 'egg biryani', {}), [rows[0]])
  assert.deepEqual(rank(rows, 'eggetarian', parse('eggetarian')), [
    rows[0],
    rows[2],
  ])
  assert.deepEqual(rank(rows, 'non veg', parse('non veg')), [rows[1]])
  assert.deepEqual(rank(rows, 'veg biryani', parse('veg biryani')), [rows[2]])
})

test('recognized exclusions are filters, never required dish names', () => {
  const text = 'chicken under ₹300, no eggs and no dairy'
  assert.equal(exclusionClarification(text), null)
  assert.deepEqual(parse(text).avoid, ['egg', 'dairy'])
  assert.equal(foodQuery(text).replace(',', '').trim(), 'chicken')
  assert.equal(exclusionClarification('avoid peanuts, under ₹300'), null)
  assert.ok(exclusionClarification('no milk and no sesame'))
})

test('negative orders, unsupported vegan requests and zero limits need clarification', async () => {
  for (const t of [
    "don't order biryani",
    'cancel order',
    'vegan meal',
    'under 0',
    'within 0 minutes',
  ]) {
    const result = await runTurn('', t)
    assert.equal(result.kind, 'clarify')
    assert.deepEqual(result.trace, [])
  }
})

test('ordinal add never selects a pick from before an unsuccessful search', () => {
  const old = { picks: [{ id: 'old' }] }
  assert.equal(latestPick([old, { search: true }], 0), undefined)
  assert.equal(latestPick([old, { stale: true }], 0), undefined)
  assert.equal(
    latestPick([old, { picks: [{ id: 'new' }] }, { text: 'updated cart' }], 0)
      .id,
    'new',
  )
})

test('cart steppers update one dish ID, preserving other quantities and positions', () => {
  const left = Object.freeze({
    restaurant_id: 'R001',
    id: 'D0004',
    name: 'Rava Upma',
    price: 286,
    quantity: 2,
  })
  const right = Object.freeze({ ...left, id: 'D0003', price: 343, quantity: 1 })
  const initial = Object.freeze([left, right])
  const plus = withQuantity(initial, left, 3)
  assert.deepEqual(
    plus.map((d) => [d.id, d.quantity]),
    [
      ['D0004', 3],
      ['D0003', 1],
    ],
  )
  assert.equal(plus[1], right)
  const minus = withQuantity(plus, left, 2)
  assert.deepEqual(minus, initial)
  const plusOther = withQuantity(minus, right, 2)
  assert.equal(plusOther[0], minus[0])
  const remaining = withQuantity(plusOther, left, 0)
  assert.deepEqual(remaining, [{ ...right, quantity: 2 }])
  assert.deepEqual(withQuantity(remaining, left, 1, true), [
    ...remaining,
    { ...left, quantity: 1 },
  ])
  assert.throws(() => withQuantity(remaining, left, 3), /STALE_CART/)
  assert.throws(
    () => withQuantity(initial, { ...left, restaurant_id: 'R007' }, 2),
    /STALE_CART/,
  )
  for (const n of [-1, 1.5, 100, NaN])
    assert.throws(() => withQuantity(initial, left, n), /QUANTITY_LIMIT/)
})

test('budget dialog uses both lines exactly once and a single delivery charge', () => {
  const a = { id: 'D0005', restaurant_id: 'R001', price: 286, quantity: 1 }
  const b = { id: 'D0001', restaurant_id: 'R001', price: 343, quantity: 1 }
  const profile = { budget: 1200 },
    limits = { cap: 69999 }
  assert.equal(budgetDecision([a, b], profile, limits), null)
  const items = withQuantity([a, b], a, 2)
  const bill = budgetDecision(items, profile, limits)
  assert.deepEqual(
    [bill.subtotal, bill.tax, bill.delivery, bill.total],
    [91500, 4575, 2000, 98075],
  )
  assert.equal(bill.hard, false)
  assert.equal(
    budgetDecision(withQuantity(items, b, 2), profile, limits).hard,
    true,
  )
})

test('late status replies cannot undo delivery, cancellation or another order', () => {
  const recent = { order_id: 'A', status: 'PREPARING', remaining_minutes: 12 }
  assert.equal(orderStatus(recent, { ...recent, status: 'ACCEPTED' }), recent)
  assert.equal(orderStatus(recent, { ...recent, order_id: 'B' }), recent)
  assert.equal(
    orderStatus(recent, { ...recent, remaining_minutes: 14 }).remaining_minutes,
    12,
  )
  for (const status of ['CANCELLED', 'DELIVERED']) {
    const done = { ...recent, status }
    assert.equal(orderStatus(done, recent), done)
  }
})

test('old tab cannot add, preview, clear filters or change search after profile save', async () => {
  const res = await register({ city: 'Chennai', diet: 'all', budget: 5000 })
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const { sessionTag, cart, profile } = await res.json()
  const auth = { cookie, 'x-twiggy-session': sessionTag }
  const version = cart.version
  const saved = await (
    await send(
      {
        name: 'profile',
        args: { version, profile: { ...profile, diet: 'veg' } },
      },
      auth,
    )
  ).json()
  for (const [name, args] of [
    [
      'add_to_cart',
      { version, restaurant_id: 'R120', dish_id: 'D2991', quantity: 1 },
    ],
    ['preview_order', { version }],
    [
      'quantity',
      { version, restaurant_id: 'R120', dish_id: 'D2991', quantity: 2 },
    ],
    ['clearSearch', { version }],
    ['turn', { version, text: 'spicy food under ₹250' }],
  ]) {
    const reply = await send({ name, args }, auth)
    assert.match(await reply.text(), /STALE_CART/, name)
  }
  const state = await (await send({ name: 'me' }, auth)).json()
  assert.deepEqual(state.cart, saved.cart)
  assert.deepEqual(state.limits, {})
  assert.equal((await send({ name: 'logout' }, auth)).status, 200)
})
