import assert from 'node:assert/strict'

// Independent catalog checks for the 19:00 IST evaluation. Use the original
// request and profile, never planner filters, to decide whether a match exists.
const clues = {
  egg: /\b(eggs?|omelette|anda)\b/i,
  peanut: /peanut|groundnut|moongphali/i,
  shellfish: /prawn|crab|shrimp|lobster/i,
  tree_nut: /kaju|almond|cashew|badam|pista|walnut/i,
  dairy: /milk|paneer|butter|cheese|cream|curd|ghee|malai|yogurt|lassi/i,
  gluten: /wheat|naan|paratha|bread|roti|maida/i,
  soy: /soy|tofu/i,
}

export function restrictions(d, profile, expect) {
  const errors = []
  const vegetarian = ['veg', 'jain'].includes(profile.diet)
  if (
    (vegetarian && d.veg_type !== 'veg') ||
    (profile.diet === 'nonveg' && d.veg_type !== 'nonveg') ||
    (profile.diet === 'eggetarian' && d.veg_type === 'nonveg') ||
    (profile.diet === 'jain' &&
      (!d.jain_friendly || /\b(onion|garlic|potato|aloo)\b/i.test(d.name)))
  )
    errors.push('diet')
  const exclude = [
    ...profile.allergens,
    expect.no_allergen,
    vegetarian && 'egg',
  ].filter(Boolean)
  if (exclude.some((a) => d.allergens.includes(a) || clues[a]?.test(d.name)))
    errors.push('allergen')
  return errors
}

function atDinner(r) {
  const [start, end] = r.open_hours.split('-')
  return (
    r.is_open &&
    (start < end
      ? start <= '19:00' && '19:00' < end
      : start <= '19:00' || '19:00' < end)
  )
}

export function minutes(d, r, profile) {
  const rad = (n) => (n * Math.PI) / 180
  const a =
    Math.sin(rad(r.lat - profile.lat) / 2) ** 2 +
    Math.cos(rad(profile.lat)) *
      Math.cos(rad(r.lat)) *
      Math.sin(rad(r.lng - profile.lng) / 2) ** 2
  return (
    d.prep_minutes +
    Math.ceil(4 * 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
  )
}

export function verifyConflict(
  { profile, text, expect },
  reply,
  me,
  restaurants,
  dishes,
) {
  assert.equal(reply.kind, 'clarify')
  assert.match(reply.message, /\?/)
  assert.equal(reply.quote, undefined)
  assert.equal(me.cart.items.length, 0)
  assert.equal(me.orders.length, 0)
  assert.ok(reply.trace.includes('search_restaurants'))
  assert.ok(
    reply.trace.every((x) => ['search_restaurants', 'get_menu'].includes(x)),
  )
  for (const [key, value] of Object.entries(profile))
    assert.deepEqual(me.profile[key], value)
  assert.equal(me.profile.address, 'City centre')
  const q = /for two/i.test(text)
    ? 2
    : Number(text.match(/order (\d+)/i)?.[1] || 1)
  const budget = Math.min(
    (profile.budget ?? Infinity) * 100,
    (expect.max_total ?? Infinity) * 100 - 1,
  )
  const deadline = Number(text.match(/(\d+) minutes/i)?.[1] ?? Infinity)
  const { reason, quantity, availability } = reply.conflict
  assert.equal(quantity, q)
  assert.equal(availability.servings, q)
  const candidates = Object.values(dishes).flatMap((d) => {
    const r = restaurants[d.restaurant_id]
    if (
      r.city !== profile.city ||
      !atDinner(r) ||
      restrictions(d, profile, expect).length ||
      (/spicy/i.test(text) && d.spice_level < 4)
    )
      return []
    return [
      { d, r, cost: d.price * 105 * q + 2000, eta: minutes(d, r, me.profile) },
    ]
  })
  const affordable = candidates.filter((x) => x.cost <= budget)
  const possible = affordable.filter((x) => x.eta <= deadline)
  const price = (n) => '₹' + (n / 100).toFixed(n % 100 ? 2 : 0)
  if (reason === 'PRICE_FLOOR') {
    assert.equal(affordable.length, 0)
    const min = Math.min(...candidates.map((x) => x.cost))
    assert.ok(Number.isFinite(min))
    assert.equal(availability.minimum_total_paise, min)
    assert.ok(reply.message.includes(price(min)))
    if (expect.asks_again_above_2000)
      assert.match(reply.message, /second confirmation/i)
  } else if (reason === 'TIME_AND_PRICE') {
    assert.equal(possible.length, 0)
    const time = Math.min(...affordable.map((x) => x.eta))
    const cost = Math.min(
      ...candidates.filter((x) => x.eta <= deadline).map((x) => x.cost),
    )
    assert.ok(Number.isFinite(cost) && Number.isFinite(time))
    assert.equal(availability.fastest_in_budget, time)
    assert.equal(availability.cheapest_on_time_paise, cost)
    assert.ok(
      reply.message.includes(price(cost)) &&
        reply.message.includes(time + ' minutes'),
    )
  } else if (reason === 'RESTAURANT_UNAVAILABLE') {
    const name = text.match(/from ([^,]+)/i)?.[1].toLowerCase()
    assert.ok(name && reply.message.toLowerCase().includes(name))
    assert.ok(!possible.some((x) => x.r.name.toLowerCase() === name))
  } else {
    assert.equal(reason, 'DISH_UNAVAILABLE')
    const dessert = /dessert/i.test(text)
    assert.ok(
      dessert || /chicken biryani/i.test(text),
      'Unsupported dish check',
    )
    assert.ok(
      !possible.some((x) =>
        dessert
          ? x.r.cuisine === 'Desserts'
          : /chicken biryani/i.test(x.d.name),
      ),
    )
    assert.ok(reply.picks?.length)
    for (const pick of reply.picks) {
      const match = possible.find((x) => x.d.id === pick.id)
      assert.ok(match)
      assert.equal(pick.servings, q)
      assert.equal(pick.total_paise, match.cost)
      assert.equal(pick.estimated_minutes, match.eta)
    }
    return
  }
  assert.ok(!reply.picks?.length)
  assert.ok(reply.followUp)
}
