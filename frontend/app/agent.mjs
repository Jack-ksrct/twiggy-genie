export const cities = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}
export const defaults = {
  city: 'Bengaluru',
  diet: 'veg',
  allergens: [],
  budget: 500,
}
// IST has a fixed +05:30 offset. Match the backend's inclusive opening,
// exclusive closing and overnight windows regardless of the browser timezone.
export function serviceHours(schedule, now) {
  if (schedule === null)
    return { open: false, label: 'Temporarily unavailable' }
  const parts = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/.exec(
    schedule,
  )
  if (!parts) return null
  const [, h1, m1, h2, m2] = parts.map(Number)
  const start = h1 * 60 + m1,
    end = h2 * 60 + m2
  if (start === end) return null
  const minute = (Math.floor(now / 60000) + 330) % 1440
  const overnight = start > end
  const open = overnight
    ? minute >= start || minute < end
    : minute >= start && minute < end
  const clock = (h, m) =>
    (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM')
  return {
    open,
    label:
      clock(h1, m1) +
      ' – ' +
      clock(h2, m2) +
      ' IST' +
      (overnight ? ' · Overnight' : ''),
  }
}

export const diets = {
  all: 'All dishes',
  veg: 'Vegetarian',
  nonveg: 'Non-veg',
  eggetarian: 'Eggetarian',
  jain: 'Jain',
}
export function mealPreferences(profile, limits) {
  const levels = ['all', 'nonveg', 'eggetarian', 'veg', 'jain']
  return {
    ...profile,
    diet:
      profile.diet !== 'nonveg' &&
      levels.indexOf(limits.diet) > levels.indexOf(profile.diet)
        ? limits.diet
        : profile.diet,
    allergens: [...new Set([...profile.allergens, ...(limits.avoid || [])])],
  }
}
export const money = (p) =>
  '₹' +
  (p / 100).toLocaleString('en-IN', {
    minimumFractionDigits: p % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })
export const capLabel = (cap) =>
  cap % 100 === 99 ? 'under ' + money(cap + 1) : 'up to ' + money(cap)

// A new search owns the ordinal references, including one with zero results.
export function latestPick(messages, index) {
  const result = messages.findLast((m) => m.search || m.picks || m.stale)
  return result?.stale ? undefined : result?.picks?.[index]
}

function checkServings(servings) {
  if (!Number.isInteger(servings) || servings < 1 || servings > 99)
    throw Error('QUANTITY_LIMIT')
}

export function servingOffer(dish, servings) {
  if (servings == null) return dish
  checkServings(servings)
  return { ...dish, servings, total_paise: dish.price * servings * 105 + 2000 }
}

export function resolveSelection(selection, menu, items, lastAdded) {
  if (selection.servings != null) checkServings(selection.servings)
  const choices = menu?.picks ?? menu?.previews ?? []
  const last = items.find((item) => item.id === lastAdded)
  const dish =
    selection.index != null
      ? choices[selection.index]
      : (last ??
        (choices.length === 1
          ? choices[0]
          : !menu && items.length === 1
            ? items[0]
            : null))
  if (!dish) return null
  return {
    dish: servingOffer(dish, selection.servings ?? dish.servings ?? 1),
    preview: !!menu?.previews?.includes(dish),
  }
}

export function orderStatus(current, next) {
  const sequence = [
    'PLACED',
    'ACCEPTED',
    'PREPARING',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
  ]
  if (
    !current ||
    current.order_id !== next.order_id ||
    current.status === 'CANCELLED' ||
    current.status === 'DELIVERED'
  )
    return current
  if (next.status === 'CANCELLED') return next
  if (sequence.indexOf(next.status) < sequence.indexOf(current.status))
    return current
  return {
    ...next,
    remaining_minutes: Math.min(
      current.remaining_minutes,
      next.remaining_minutes,
    ),
  }
}

// Keep every existing row in place. Only a new dish goes to the end.
export function withQuantity(items, dish, quantity, adding = false) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99)
    throw Error('QUANTITY_LIMIT')
  const index = items.findIndex((item) => item.id === dish.id)
  if (index < 0) {
    if (!adding || !quantity) throw Error('STALE_CART')
    return [...items, { ...dish, quantity }]
  }
  if (items[index].restaurant_id !== dish.restaurant_id)
    throw Error('STALE_CART')
  if (!quantity) return items.filter((item) => item.id !== dish.id)
  return items.map((item, i) => (i === index ? { ...item, quantity } : item))
}

// A tap on a saved menu can add only the exact, freshly validated offer.
export function matchingOffer(picks, offer) {
  if (!offer.previousPrice || !picks?.length) return null
  // A live preview has a dish ID. Older transcripts have only display text.
  const candidates = offer.id ? picks.filter((d) => d.id === offer.id) : picks
  if (candidates.length !== 1) return null
  const [d] = candidates
  return d.name === offer.name &&
    d.r.name === offer.restaurant &&
    d.servings === offer.servings &&
    money(d.total_paise) === offer.previousPrice
    ? d
    : null
}

export function deliveryGroups(cart) {
  if (!cart.items.length) return []
  if (!cart.deliveries)
    return [{ ...cart, restaurant_id: cart.items[0].restaurant_id }]
  return cart.deliveries.map((group) => ({
    ...group,
    items: cart.items.filter((d) => d.restaurant_id === group.restaurant_id),
  }))
}

// Preview the proposed bill in integer paise. The server reprices it on save.
export function budgetDecision(items, profile, filters) {
  if (!items.length) return null
  const subtotal = items.reduce((s, d) => s + d.price * d.quantity * 100, 0)
  const restaurants = new Set(items.map((d) => d.restaurant_id))
  const tax = Math.floor(subtotal / 20),
    delivery = restaurants.size * 2000
  const total = subtotal + tax + delivery
  const maximum =
    profile.budget == null
      ? Infinity
      : profile.budget * 100 - Number(!!profile.exclusive)
  const hard = total > maximum
  if (
    !hard &&
    (filters.cap == null ||
      total <= filters.cap ||
      [...restaurants].every((id) => filters.profile_budget_for?.includes(id)))
  )
    return null
  return { subtotal, tax, delivery, total, hard, maximum, cap: filters.cap }
}
export const line = (d, q) => ({
  dish_id: d.id,
  restaurant_id: d.restaurant_id,
  quantity: q,
})

export async function api(sessionTag, name, args, onRow) {
  const response = await fetch('/api/genie', {
    method: 'POST',
    keepalive: name === 'appendChat',
    headers: {
      'Content-Type': 'application/json',
      ...(sessionTag ? { 'x-twiggy-session': sessionTag } : {}),
    },
    body: JSON.stringify({ name, args }),
  })
  if (!response.ok) {
    const error = (await response.json().catch(() => null))?.error
    if (
      error === 'SESSION_CHANGED' ||
      (sessionTag && response.status === 401 && name !== 'login')
    )
      window.location.reload()
    throw Error(
      error ||
        (response.status === 429
          ? 'Please wait a minute before retrying.'
          : 'Request failed'),
    )
  }
  if (['login', 'signup', 'logout'].includes(name)) {
    // Other tabs can refresh stale account views. Never store credentials.
    try {
      localStorage.setItem('twiggy-account-change', String(Date.now()))
    } catch {}
  }
  if (!onRow) return response.json()
  let buffer = ''
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const rows = (buffer + value).split('\n')
    buffer = rows.pop()
    for (const row of rows) onRow(JSON.parse(row))
  }
}

export async function openSession(request = api) {
  try {
    const me = await request('', 'session')
    if (me?.legacyTag) return { legacyTag: me.legacyTag }
    return me?.email && me.sessionTag && me.sessionSeconds > 0 ? me : null
  } catch (error) {
    if (!/Unauthorized|expired token|SIGN_IN_REQUIRED/.test(error.message))
      throw error
    return null
  }
}

const exclusions = {
  peanut: /peanuts?|groundnuts?|moongphali/,
  tree_nut:
    /cashews?|kaju|tree[ _-]nuts?|almonds?|badam|walnuts?|pista(?:chios?)?/,
  egg: /\beggs?\b|omelette|\banda\b/,
  soy: /soy|soya|tofu/,
  gluten: /gluten|wheat|maida/,
  dairy: /dairy|milk|lactose|cheese|butter|ghee|paneer|curd/,
  shellfish: /shellfish|prawns?|shrimp|crabs?|lobster/,
}
const knownExclusion = new RegExp(
  '^(?:nuts?|' +
    Object.values(exclusions)
      .map((re) => re.source)
      .join('|') +
    ')$',
)

export function exclusionClarification(text) {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
  if (!/allerg|intoleran|\b(?:without|avoid|exclude|no)\s|\bfree\b/.test(t))
    return null
  // Only accept a complete list. Ambiguous prose goes back to the user
  // before any chat action can change preferences or select a meal.
  const list = t.match(
    /\b(?:allergic to|intolerant to|no|without|avoid|exclude)\s+(.+)$/,
  )
  if (list && !/allerg|intoleran|\bfree\b/.test(t.slice(0, list.index))) {
    const terms = list[1]
      .replace(/,\s*i(?: am|'m) (?:vegetarian|jain)$/, '')
      .replace(
        /,?\s+(?:under|below|within|up to)\s+(?:₹|rs\.?)?\s*\d[\d,.]*(?:\s+min(?:ute)?s?)?$/,
        '',
      )
      .split(/\s*(?:,\s*(?:and\b)?|\band\b|\bor\b|&)\s*/)
      .map((term) => term.replace(/^(?:no|without|avoid|exclude)\s+/, ''))
    if (terms.every((term) => knownExclusion.test(term))) return null
  }
  // A standalone "gluten free" clause can follow a meal request.
  const clauses = t.split(/,\s*/)
  const free = clauses.pop().match(/^([\w -]+?)[ -]free$/)
  if (
    free &&
    knownExclusion.test(free[1]) &&
    (clauses.length === 0 ||
      /^(?:jain|vegetarian|veg) food$/.test(clauses.join(', ')))
  )
    return null
  return 'I can’t verify the full exclusion list. Please send it separately, such as “avoid peanuts and dairy”. The catalog covers peanuts, tree nuts, eggs, soy, gluten, dairy and shellfish. If an exclusion is outside that list, I can’t filter for it.'
}

// Parse time first so a request like "under 30 mins" never sets a ₹30 cap.
const timePhrase =
  /\b(?:(under|less than|within|below|in|up to)\s+)?(\d+|one|an?)\s*(?:min(?:ute)?s?|hours?|hrs?)\b/g
const pricePhrase =
  /(?:\b(under|below|up to|within|budget(?: of| is)?|less than|at most|max(?:imum)?)\s*(?:rs\.?|inr|₹)?|(?:₹|\brs\.?|\binr))\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(k\b)?(?![\d.]|\s*(?:min|hrs?|hours?)\b)(?:\s*(?:rs\.?|rupees?|inr)\b)?/g
const strict = /^(?:under|below|less than)$/

export function parse(text, previous = {}) {
  const t = text
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '')
  const times = [...t.matchAll(timePhrase)].map(
    ([phrase, qualifier, digits]) =>
      Number(/^\d+$/.test(digits) ? digits : 1) *
        (/h(?:ou)?rs?$/.test(phrase) ? 60 : 1) -
      Number(strict.test(qualifier)),
  )
  const prices = [...t.replace(timePhrase, ' ').matchAll(pricePhrase)].map(
    ([, qualifier, amount, k]) =>
      Math.round(Number(amount.replaceAll(',', '')) * (k ? 100000 : 100)) -
      Number(strict.test(qualifier)),
  )
  const avoid = new Set(previous.avoid)
  const directive = t.match(
    /\b(?:no|without|avoid|exclude|allergic to|intolerant to)\b/,
  )
  if (directive || /allerg|free|intoleran/.test(t)) {
    const subject =
      directive && !/allerg|free|intoleran/.test(t.slice(0, directive.index))
        ? t.slice(directive.index)
        : t
    if (/\bnuts?\b/.test(subject.replace(/\btree[ _-]nuts?\b/g, ''))) {
      avoid.add('peanut')
      avoid.add('tree_nut')
    }
    for (const [key, re] of Object.entries(exclusions))
      if (re.test(subject)) avoid.add(key)
  }
  return {
    ...previous,
    avoid: [...avoid],
    cap: prices.length ? Math.min(...prices) : previous.cap,
    eta: times.length ? Math.min(...times) : previous.eta,
    diet: /jain/.test(t)
      ? 'jain'
      : /\bnon[ -]?veg(etarian)?\b/.test(t)
        ? 'nonveg'
        : /\beggetarian\b/.test(t)
          ? 'eggetarian'
          : /\bveg(etarian)?\b/.test(t)
            ? 'veg'
            : previous.diet,
    spice: /\b(?:less spicy|mild|not spicy|non[ -]?spicy)\b/.test(t)
      ? -1
      : /\bextra spicy\b/.test(t)
        ? 2
        : /\b(?:spicy|hot)\b/.test(t)
          ? 1
          : previous.spice,
  }
}
export function matches(d, f) {
  const words = {
    peanut: /peanut|groundnut/i,
    tree_nut: /cashew|kaju|almond|badam|pista/i,
    dairy: /milk|butter|cheese|paneer|cream|curd|ghee/i,
    egg: /egg/i,
    soy: /soy|tofu/i,
    gluten: /wheat|bread|naan|roti/i,
    shellfish: /shrimp|prawn|crab/i,
  }
  return (
    !(f.avoid || []).some(
      (a) => d.allergens.includes(a) || words[a]?.test(d.name),
    ) &&
    (f.diet === 'nonveg'
      ? d.veg_type === 'nonveg'
      : f.diet === 'eggetarian'
        ? d.veg_type === 'veg' || d.veg_type === 'egg'
        : !f.diet ||
          f.diet === 'all' ||
          (d.veg_type === 'veg' && !d.allergens.includes('egg'))) &&
    (f.diet !== 'jain' || d.jain_friendly) &&
    (f.spice === 2
      ? d.spice_level === 5
      : f.spice === 1
        ? d.spice_level >= 4
        : f.spice === -1
          ? d.spice_level <= 2
          : true)
  )
}
export function foodQuery(text) {
  return text
    .replace(/^(?:(?:hi|hey|hello|bro|genie)\b[\s,!?.]*)+/i, '')
    .replace(timePhrase, ' ')
    .replace(pricePhrase, ' ')
    .replace(
      /\b(?:no|without|avoid|exclude|allergic to|intolerant to)\s+.*$/,
      ' ',
    )
    .replace(/\b(?:tree[ -]nuts?|\w+)[ -]free\b/g, ' ')
    .replace(
      /\b(?:i(?:'m| am) (?:a )?|i(?:'d like| feel like) |how about |can i have |something to eat|give me|please|show me|suggest me)\b/g,
      ' ',
    )
    .replace(
      /\b(?:non[ -]?veg(?:etarian)?|non[ -]?spicy|eggetarian|suggest(?:ions?)?|foods|options|rupees|serves|people|persons|portions?|servings?|only|menu|menus|list|available)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim()
}
export const spiceLabels = { '-1': 'Mild', 1: 'Spicy', 2: 'Extra spicy' }

export function foodTerms(text) {
  return foodQuery(text.toLowerCase())
    .replace(/\b(?:extra|bro|faster|cheaper|pick|picks|bring|me)\b/g, ' ')
    .replace(/[^a-z ]/g, ' ')
    .split(/ +/)
    .filter(
      (w) =>
        w.length > 2 &&
        !/^(the|and|for|from|something|under|within|vegetarian|veg|spicy|hot|mild|less|not|with|without|allergic|order|add|minutes?|mins?|want|show|find|some|food|near|meals?|light|nice|whatever|they|recommendations?|office|quick|fast|delivery|best|top|rated|dinner|lunch|breakfast|please|recommend|options?|that|arrives?|get|delivered|popular|budget|friendly|anything|surprise|than|below|jain|non|free|highly|rating|cheapest|cheap|today|craving|looking|can|you|give|avoid|more|make|three|two|one|servings?|dishes|what|good|around|time|fastest)$/.test(
          w,
        ),
    )
}

export function rank(rows, text, f) {
  const t = text.toLowerCase()
  const terms = foodTerms(t)
  return rows
    .filter(
      (d) =>
        matches(d, f) &&
        d.total_paise <= (f.cap ?? Infinity) &&
        d.estimated_minutes <= (f.eta ?? Infinity) &&
        terms.every((term) =>
          (d.name + ' ' + d.r.name + ' ' + d.r.cuisine)
            .toLowerCase()
            .includes(term),
        ),
    )
    .sort((a, b) =>
      /quick|fast/.test(t)
        ? a.estimated_minutes - b.estimated_minutes
        : /cheap|budget/.test(t)
          ? a.price - b.price
          : b.rating - a.rating || a.estimated_minutes - b.estimated_minutes,
    )
}
