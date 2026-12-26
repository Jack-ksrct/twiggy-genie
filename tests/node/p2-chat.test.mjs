// Pure regression coverage for the P2 chat fixes and their English/Tanglish
// variants. No live server is needed; these are the exact helpers used by the
// chat fast paths and the planner.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  budgetDecision,
  catalogIssues,
  cheapestOffer,
  cuisineMismatch,
  exclusionClarification,
  foodTerms,
  friendlySteps,
  highestRatedOffer,
  matches,
  mealPreferences,
  parse,
  rank,
} from '../../frontend/app/agent.mjs'
import {
  normalizeRequest,
  selectionRequest,
  servingCount,
  clearCartRequest,
  relativeOffer,
  UNSUPPORTED_LANGUAGE,
} from '../../frontend/app/language.mjs'
import { carriedSubject, runTurn } from '../../frontend/app/api/genie/planner.mjs'

const now = new Date('2026-12-21T13:30:00Z') // 19:00 IST
const openHours = '10:00-23:00'
const r = (id = 'R001', name = 'Chaat Hub 1') => ({
  id,
  name,
  cuisine: 'North Indian',
  open_hours: openHours,
})
const dish = (id, name, price, restaurant_id = 'R001', extra = {}) => ({
  id,
  name,
  price,
  restaurant_id,
  total_paise: price * 105 + 2000,
  estimated_minutes: 25,
  rating: 4.5,
  spice_level: 2,
  veg_type: 'veg',
  jain_friendly: false,
  allergens: [],
  r: r(restaurant_id),
  ...extra,
})
const profile = {
  city: 'Bengaluru',
  diet: 'veg',
  allergens: [],
  budget: 500,
  exclusive: false,
}
const savedFilters = { diet: 'veg', avoid: [] }

test('P2 #6 polite replies, free delivery and non-catalog sugar free are not exclusions', () => {
  for (const phrase of [
    'No thanks',
    'No problem',
    'free delivery',
    'gluten-free pizza',
    'dairy free food',
    'sugar free dessert',
    'no spicy food',
    'fish without spice',
  ])
    assert.equal(exclusionClarification(phrase), null, phrase)
  assert.equal(parse('gluten-free pizza').avoid.includes('gluten'), true)
  assert.equal(parse('dairy free food').avoid.includes('dairy'), true)
  assert.equal(parse('no spicy food').spice, -1)
  assert.equal(parse('fish without spice').spice, -1)
})

test('P2 #6 strict allergy and unknown ingredient handling is preserved', () => {
  assert.deepEqual(new Set(parse('allergic to peanuts and dairy').avoid), new Set(['peanut', 'dairy']))
  assert.deepEqual(new Set(parse('without eggs or milk').avoid), new Set(['egg', 'dairy']))
  assert.match(exclusionClarification('avoid sesame'), /can’t verify the full exclusion list/)
  assert.match(
    exclusionClarification('I am allergic to peanuts and sesame'),
    /can’t verify the full exclusion list/,
  )
  assert.equal(exclusionClarification('no peanuts'), null)
  assert.equal(exclusionClarification('no peanut butter'), null)
  assert.deepEqual(
    new Set(parse('no peanut butter').avoid),
    new Set(['peanut', 'dairy']),
  )
})

test('P2 #5 temporary chat filters never change saved preferences or cart eligibility', () => {
  const paneer = dish('D1', 'Paneer Tikka', 250, 'R001', {
    allergens: ['dairy'],
  })
  const effective = mealPreferences(profile, {
    diet: 'nonveg',
    avoid: ['peanut'],
  })
  assert.equal(effective.diet, 'veg')
  assert.deepEqual(effective.allergens, ['peanut'])
  // Any saved allergen still blocks an item even if a temporary chat filter
  // doesn't mention it, and saved empty allergens don't block it.
  assert.equal(matches(paneer, { diet: profile.diet, avoid: ['dairy'] }), false)
  assert.equal(matches(paneer, { diet: profile.diet, avoid: profile.allergens }), true)
  const capDecision = budgetDecision([{ ...paneer, quantity: 1 }], profile, {
    cap: 1000,
  })
  assert.equal(capDecision.hard, false)
  assert.equal(capDecision.cap, 1000)
})

test('P2 #1 cheapest resolves only within last displayed eligible results', () => {
  const cheap = dish('D1', 'Idli Sambar', 180, 'R001', {
    name: 'Idli Sambar (Small)',
  })
  const expensive = dish('D2', 'Masala Dosa', 320, 'R001')
  const cheapest = cheapestOffer([expensive, cheap], {
    profile,
    now,
    cart: [],
  })
  assert.equal(cheapest.dish.id, 'D1')

  // A cheaper dish found outside the displayed results must never be chosen.
  const outside = dish('D3', 'Cheaper Soup', 99, 'R002')
  assert.equal(
    cheapestOffer([expensive, cheap], { profile, now, cart: [] }).dish.id,
    'D1',
  )
  assert.notEqual(cheapestOffer([expensive, cheap], { profile, now, cart: [] }).dish.id, outside.id)
})

test('P2 #1 ambiguous or disallowed cheapest asks instead of adding', () => {
  const a = dish('D1', 'Idli Sambar', 180, 'R001')
  const b = dish('D2', 'Medu Vada', 180, 'R001')
  assert.equal(
    cheapestOffer([a, b], { profile, now, cart: [] }).tied.length,
    2,
  )
  const dairy = dish('D3', 'Rasmalai', 150, 'R001', { allergens: ['dairy'] })
  const rechecked = cheapestOffer([a, dairy], {
    profile: { ...profile, allergens: ['dairy'] },
    now,
    cart: [],
  })
  assert.equal(rechecked.dish.id, 'D1')
  assert.equal(cheapestOffer([], { profile, now }).error, 'NO_RESULTS')
  const closed = dish('D4', 'Early Bird', 120, 'R001', {
    r: { ...r(), open_hours: '00:00-01:00' },
  })
  assert.equal(cheapestOffer([closed], { profile, now }).error, 'NONE_ELIGIBLE')
})

test('P2 #2 food for 4 people is a suggestion, not a selection or cart command', () => {
  assert.equal(selectionRequest(normalizeRequest('Food for 4 people')), null)
  assert.equal(selectionRequest(normalizeRequest('food for four people')), null)
  assert.equal(parse('food for 4 people').cap, undefined)
  // Number words in a people phrase are not ordinal card selections.
  assert.equal(selectionRequest(normalizeRequest('add two of the first one')).servings, 2)
})

test('P2 #3 clear-cart commands do not collide with dish removal', () => {
  for (const phrase of [
    'clear my cart',
    'empty the cart',
    'remove all items',
    'remove everything',
    'remove all',
  ]) {
    assert.equal(clearCartRequest(normalizeRequest(phrase)), true, phrase)
    assert.equal(selectionRequest(normalizeRequest(phrase)), null, phrase)
  }
  assert.equal(clearCartRequest('clear filters'), false)
  assert.equal(clearCartRequest('remove dosa'), false)
})

test('P3 budget ranges, negative budgets and city-scoped food queries', () => {
  assert.equal(parse('between ₹200 and ₹400').cap, 40000)
  assert.equal(parse('between ₹200 and ₹400').floor, 20000)
  assert.equal(parse('₹200 to ₹400').cap, 40000)
  assert.equal(parse('meals between 200 and 300').cap, 30000)
  assert.equal(foodTerms('meals between 200 and 300').length, 0)
  assert.equal(parse('budget -200').cap, -1)
  assert.equal(parse('spicy food under ₹300').spice, 1)
  assert.equal(parse('spicy food under ₹300').cap, 29999)
  assert.equal(foodTerms('show me biryani').join(','), 'biryani')
  assert.equal(foodTerms('show me dosa').join(','), 'dosa')
  assert.equal(relativeOffer('add the highest rated').mode, 'highestRated')
  assert.equal(relativeOffer('add the cheapest one').mode, 'cheapest')
  assert.equal(
    servingCount(relativeOffer('add four of the cheapest').quantityWord),
    4,
  )
  assert.equal(foodTerms('no thanks, just show me dosa').join(','), 'dosa')
  assert.equal(parse('very very spicy').spice, 2)
  assert.equal(
    rank(
      [dish('D1', 'Masala Dosa', 200), dish('D2', 'Chicken Biryani', 240, 'R002', { veg_type: 'nonveg' })],
      'show me biryani',
      { ...savedFilters, diet: 'all' },
    ).map((d) => d.id).join(','),
    'D2',
  )
})

test('P3 English, Tanglish and Hinglish normalization keeps restrictions intact', () => {
  assert.equal(normalizeRequest('Bro, dosai kaaram kammiyanum'), 'dosa mild')
  assert.equal(normalizeRequest('en order enga irukku'), 'track my order')
  assert.equal(normalizeRequest('200 rupay ke andar biryani'), 'under 200 biryani')
  assert.equal(normalizeRequest('sabse sasta khana'), 'cheapest')
  assert.equal(normalizeRequest('no peanut butter'), 'no peanut butter')
  assert.equal(normalizeRequest('verkadalai illama'), 'without peanut')
  assert.equal(normalizeRequest('verkadalai illama'), 'without peanut')
  assert.equal(exclusionClarification(normalizeRequest('verkadalai illama')), null)
  assert.match(
    exclusionClarification(normalizeRequest('ellu illama')),
    /can’t verify/,
  )
})

test('P3 spelled, romanized and translated requests stay safe, unsupported scripts ask', async () => {
  assert.equal(normalizeRequest('masla dosaa'), 'masala dosa')
  assert.equal(normalizeRequest('very very spicy'), 'extra spicy')
  assert.equal(normalizeRequest('மசாலா தோசை'), 'masala dosa')
  assert.equal(normalizeRequest('बहुत तीखा बिरयानी'), 'extra spicy biryani')
  assert.equal(normalizeRequest('தமிழ் இல்லை'), UNSUPPORTED_LANGUAGE)
  assert.equal(normalizeRequest('नमस्ते खाना'), UNSUPPORTED_LANGUAGE)
  assert.equal(parse('no fish').avoid.includes('fish'), true)
  assert.equal(
    matches(
      dish('D9', 'Fish Curry', 220, 'R001', {
        veg_type: 'nonveg',
        allergens: ['fish'],
      }),
      { diet: 'all', avoid: ['fish'] },
    ),
    false,
  )
  const unsupported = await runTurn('', 'தமிழ் இல்லை')
  assert.equal(unsupported.kind, 'clarify')
  assert.match(unsupported.message, /English, Hinglish or Tanglish/)
  for (const [text, expected] of [
    ['thanks', 'Happy to help'],
    ['how spicy is it?', 'spice level from 1 to 5'],
    ['help', 'Tell me a dish, cuisine'],
    ['no thanks', 'Tell me what you’d like to eat next'],
  ]) {
    const reply = await runTurn('', text)
    assert.match(reply.message, new RegExp(expected), text)
  }
})

test('P3 subject carry-over only applies to refinements, not fresh searches', () => {
  assert.equal(carriedSubject('something spicy under 200', 'biryani'), '')
  assert.equal(carriedSubject('show me another dish', 'biryani'), '')
  assert.equal(carriedSubject('make it spicier', 'biryani'), 'biryani')
  assert.equal(
    carriedSubject(normalizeRequest('innum konjam spicy ah'), 'chicken biryani'),
    'chicken biryani',
  )
  assert.equal(carriedSubject('cheaper ones', 'dosa'), 'dosa')
  assert.equal(carriedSubject('spicy food under 200', 'biryani'), '')
  assert.equal(
    rank(
      [
        dish('D1', 'Masala Dosa', 200),
        dish('D2', 'Chicken Biryani', 240, 'R002', { veg_type: 'nonveg' }),
      ],
      'show me biryani and dosa',
      { ...savedFilters, diet: 'all' },
      [['biryani'], ['dosa']],
    )
      .map((d) => d.id)
      .sort()
      .join(','),
    'D1,D2',
  )
})

test('P3 catalog quality checks remove exact duplicates without assuming size pricing', () => {
  const regular = dish('D1', 'Paneer Tikka (Regular)', 200)
  const large = dish('D2', 'Paneer Tikka (Large)', 180)
  const duplicate = dish('D3', 'Paneer Tikka (Regular)', 200)
  const good = dish('D4', 'Masala Dosa (Regular)', 140)
  const goodLarge = dish('D5', 'Masala Dosa (Large)', 180)
  assert.deepEqual(
    [...catalogIssues([regular, large, duplicate, good, goodLarge])].sort(),
    ['D3'],
  )
  // Variants keep their own catalog prices; never drop or reprice them.
  assert.equal(catalogIssues([regular, large]).size, 0)
  assert.equal(cuisineMismatch({ name: 'Dosa Junction', cuisine: 'Desserts' }), true)
  assert.equal(cuisineMismatch({ name: 'Chaat Hub', cuisine: 'Street Food' }), false)
})

test('P3 highest rated offer rechecks eligibility and friendly steps hide internals', () => {
  const low = dish('D1', 'Idli Sambar', 120, 'R001', { rating: 3.5 })
  const high = dish('D2', 'Paneer Tikka', 240, 'R002', { rating: 4.9 })
  assert.equal(
    highestRatedOffer([low, high], { profile, now, cart: [] }).dish.id,
    'D2',
  )
  assert.equal(
    highestRatedOffer([low, { ...high, rating: 3.5 }], {
      profile,
      now,
      cart: [],
    }).tied.length,
    2,
  )
  assert.equal(
    highestRatedOffer([high], {
      profile: { ...profile, allergens: ['dairy'] },
      now,
      cart: [],
    }).error,
    'NONE_ELIGIBLE',
  )
  assert.equal(
    friendlySteps('Qwen 2.5 → search_restaurants → PUT /api/cart'),
    'Understood your request → Checked nearby kitchens → Updated your cart',
  )
})
