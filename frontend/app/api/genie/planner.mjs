import { connect, rest } from './client.mjs'
import {
  normalizeRequest,
  isTanglish,
  servingCount,
  selectionRequest,
  clearCartRequest,
  relativeOffer,
  UNSUPPORTED_LANGUAGE,
} from '../../language.mjs'
import { preferences } from './preferences.mjs'
import {
  exclusionClarification,
  foodQuery,
  foodTerms,
  capLabel,
  spiceLabels,
  mealPreferences,
  serviceHours,
  catalogIssues,
  parse,
  matches,
  rank,
  line,
  money,
} from '../../agent.mjs'

// Carry dish keywords only for an explicit refinement of shown results, never
// into a fresh broad search such as "something spicy under 200".
export function carriedSubject(t, previousSubject) {
  if (typeof previousSubject !== 'string' || previousSubject.length > 120)
    return ''
  if (
    /\b(?:something|anything|other|different|new|show|find|suggest|recommend|order|add|get me|top rated|food|meals?|options)\b/.test(
      t,
    )
  )
    return ''
  const refinement =
    /\b(?:more|less|cheaper|faster|quick(?:er)?|spicier|milder|same|those|these|them|it|that|still)\b/.test(
      t,
    ) ||
    /^(?:(?:extra|very|super)\s+)?(?:spicy|mild|cheap|fast|quick|within\s+\d+|under\s+\d+|upto\s+\d+)$/.test(
      t,
    )
  return refinement ? foodTerms(previousSubject).join(' ') : ''
}

export async function invoke(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args })
  if (r.isError) throw Error(r.content[0].text)
  return r.structuredContent ?? JSON.parse(r.content[0].text)
}

// An old chat can request a lookup, never a write. Some restaurants use the
// same display name for different menu IDs. Show each eligible row separately.
export async function refreshDish(
  auth,
  { name, restaurant, servings, version },
) {
  if (
    ![name, restaurant].every(
      (value) =>
        typeof value === 'string' && value.trim() && value.length <= 120,
    ) ||
    !Number.isInteger(servings) ||
    servings < 1 ||
    servings > 99
  )
    throw Error('Invalid saved dish')
  const me = await rest('/api/me', 'GET', undefined, auth)
  if (me.cart.version !== version) throw Error('STALE_CART')
  const client = await connect(auth, true)
  const trace = ['search_restaurants']
  try {
    const { restaurants, upcoming } = await invoke(
      client,
      'search_restaurants',
      {
        query: restaurant,
        include_upcoming: true,
      },
    )
    if (upcoming) {
      const opening = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(upcoming.opens_at))
      return {
        trace,
        message:
          'Kitchens in ' +
          me.profile.city +
          ' are closed. Check again after ' +
          opening +
          ' IST to add this dish.',
      }
    }
    const unavailable = {
      trace,
      message:
        name +
        ' from ' +
        restaurant +
        ' isn’t available in ' +
        me.profile.city +
        ' right now with your current preferences and limits. Your cart is unchanged.',
      followUp: 'Show me top rated dishes',
    }
    const kitchens = restaurants.filter((r) => r.name === restaurant)
    if (kitchens.length !== 1) return unavailable
    const r = kitchens[0]
    trace.push('get_menu')
    const { dishes } = await invoke(client, 'get_menu', { restaurant_id: r.id })
    const maximum =
      me.profile.budget == null
        ? Infinity
        : me.profile.budget * 100 - Number(!!me.profile.exclusive)
    const cap = Math.min(me.limits.cap ?? Infinity, maximum)
    const cart = me.basket ?? me.cart
    const picks = dishes
      .filter(
        (d) =>
          d.restaurant_id === r.id && d.name === name && matches(d, me.limits),
      )
      .map((d) => ({
        ...d,
        r,
        servings,
        total_paise: d.price * servings * 105 + 2000,
      }))
      .filter((d) => {
        const existing =
          cart.items.find((line) => line.id === d.id)?.quantity ?? 0
        return existing + servings <= 99 && d.total_paise <= cap
      })
    if (!picks.length) return unavailable
    return {
      trace,
      picks,
      message:
        (picks.length === 1
          ? 'Available now. Select Add to put this dish in your cart.'
          : 'This kitchen has several dishes with that name. Choose the one you want.') +
        ' Current prices include tax and delivery.',
    }
  } finally {
    await client.close()
  }
}

async function interpret(text) {
  const response = await fetch('http://127.0.0.1:8012/plan', {
    method: 'POST',
    body: JSON.stringify({ text }),
    // Include cold model startup and keep headroom for menu calls before the gateway deadline.
    signal: AbortSignal.timeout(process.env.CPU_ONLY ? 45000 : 20000),
  })
  if (!response.ok) throw Error('MODEL_UNAVAILABLE')
  const result = await response.json()
  if (
    !['search_restaurants', 'clarify', 'view_cart', 'track_order'].includes(
      result.tool,
    ) ||
    typeof result.query !== 'string'
  )
    throw Error('INVALID_PLAN')
  return result
}

export async function runTurn(
  auth,
  text,
  emit = () => {},
  version,
  previousSubject,
  lastPicks = [],
  shownRestaurants = [],
) {
  if (typeof text !== 'string' || !text.trim() || text.length > 500)
    throw Error('Invalid request')
  const normalized = normalizeRequest(text)
  const clarification = exclusionClarification(normalized)
  if (clarification)
    return { kind: 'refuse', message: clarification, trace: [] }
  const trace = []
  if (!normalized)
    return {
      kind: 'clarify',
      message: 'Which dish or cuisine would you like?',
      trace,
    }
  const t = normalized
  if (t === UNSUPPORTED_LANGUAGE)
    return {
      kind: 'clarify',
      message:
        'I couldn’t interpret that language reliably. Please try English, Hinglish or Tanglish, or name a dish.',
      trace,
    }
  // Fast-path simple commands instead of waiting on the local model.
  if (
    /^(?:no thanks|no thank you|thanks|thank you|thanks a lot|thank you so much|nandri|dhanyavaad|shukriya)$/.test(
      t,
    )
  )
    return {
      kind: 'clarify',
      message: 'Happy to help! Tell me what you’d like to eat next.',
      trace,
    }
  if (/^(?:help|what can you do|how does this work)$/.test(t))
    return {
      kind: 'clarify',
      message:
        'Tell me a dish, cuisine, spice level, budget or delivery time. I’ll show you current menus, check your diet and allergens, and let you review the full bill before ordering.',
      trace,
    }
  if (/^(?:how spicy(?: is it)?|spice level|what does spice mean)$/.test(t))
    return {
      kind: 'clarify',
      message:
        'Dishes show a spice level from 1 to 5. “Mild” means 1–2, “spicy” means 4–5, and “extra spicy” means 5. Allergen and ingredient details are listed under each dish.',
      trace,
    }
  if (
    /^(?:undo|clear|reset|remove) (?:my |the )?(?:last |temporary |chat )?(?:dietary |allergen |food |search )?(?:filters?|restrictions?|limits?)$/.test(
      t,
    )
  ) {
    const me = await rest('/api/me', 'GET', undefined, auth)
    const updated = await rest(
      '/api/limits/clear',
      'POST',
      { version: me.cart.version },
      auth,
    )
    return {
      kind: 'edit',
      message:
        'Cleared all temporary chat filters. Your saved diet, allergens, cart and preferences stay in place.',
      cart: updated,
      limits: updated.limits,
      trace,
    }
  }
  if (clearCartRequest(t)) {
    const me = await rest('/api/me', 'GET', undefined, auth)
    const basket = me.basket ?? me.cart
    if (!basket.items.length)
      return {
        kind: 'clarify',
        message: 'Your cart is already empty. What would you like to eat?',
        trace,
      }
    const updated = await rest(
      '/api/cart',
      'PUT',
      { version: me.cart.version, grouped: true, items: [] },
      auth,
    )
    return {
      kind: 'edit',
      message: 'Cleared your cart. What would you like to eat?',
      cart: updated,
      limits: updated.limits,
      trace,
    }
  }
  const budgetChange = t.match(
    /^(?:change|set|update) (?:my )?(?:max(?:imum)? )?budget (?:to|of|is|as) (?:₹|rs\.?|inr\s*)?(-?\d[\d,]*)\s*(?:rupees?|rs\.?|inr)?$/,
  )
  if (budgetChange) {
    const amount = Number(budgetChange[1].replaceAll(',', ''))
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000)
      return {
        kind: 'clarify',
        message:
          amount <= 0
            ? 'A budget cannot be negative or zero. Please choose a positive amount up to ₹1,00,000.'
            : 'Please choose a budget up to ₹1,00,000.',
        trace,
      }
    const me = await rest('/api/me', 'GET', undefined, auth)
    const updated = await rest(
      '/api/profile',
      'PUT',
      {
        version: me.cart.version,
        profile: { ...me.profile, budget: amount },
        remove: [],
      },
      auth,
    )
    if (updated.incompatible)
      return {
        kind: 'clarify',
        message:
          'I can’t apply that budget with the items currently in your cart. Remove the incompatible dishes first.',
        trace,
      }
    return {
      kind: 'edit',
      message:
        'Saved your maximum budget as ' +
        money(amount * 100) +
        '. I’ll use it for new suggestions and checkout.',
      cart: updated,
      limits: updated.limits,
      trace,
    }
  }
  const tanglish = isTanglish(text)
  if (
    selectionRequest(t) ||
    /^(?:please )?add(?: to (?:my |the )?cart)?(?: please)?$/.test(t)
  )
    return {
      kind: 'clarify',
      message: 'Which dish on your latest menu should I add?',
      trace,
    }
  if (/\bvegan\b/.test(t))
    return {
      kind: 'clarify',
      message:
        'This menu has no verified vegan labels. Would you like to review the available diet and allergen filters?',
      trace,
    }
  if (/\b(?:do not|don’t|don't|never|not yet|cancel|stop)\b/.test(t))
    return {
      kind: 'clarify',
      message:
        'I haven’t changed your cart. Do you want to browse dishes or review your cart?',
      trace,
    }
  const requested = parse(t)
  if (
    (requested.cap != null &&
      (!Number.isSafeInteger(requested.cap) || requested.cap <= 0)) ||
    (requested.eta != null &&
      (!Number.isSafeInteger(requested.eta) || requested.eta <= 0))
  )
    return {
      kind: 'clarify',
      message:
        requested.cap != null && requested.cap <= 0
          ? 'A budget cannot be negative or zero. Please choose a positive amount, such as ₹300.'
          : 'Please choose a positive delivery time in minutes.',
      trace,
    }
  const me = await rest('/api/me', 'GET', undefined, auth)
  if (version != null && version !== me.cart.version) throw Error('STALE_CART')
  const memory = preferences(me.orders, t)
  if (memory.requested && memory.empty)
    return {
      kind: 'clarify',
      message:
        'I don’t have any recent, uncancelled orders to suggest. What would you like to try?',
      trace,
    }
  const client = await connect(auth, true)
  const call = async (name, args) => {
    trace.push(name)
    emit({ progress: name, count: trace.length })
    return invoke(client, name, args)
  }
  // Kitchen hours are a live lookup, not a dish query or a model call.
  if (
    /\b(?:hours?|open(?:ing)?|clos(?:e|ing)|what time)\b/.test(t) &&
    !/\b(?:dish|food|meal|biryani|dosa|order|add|cheap|spicy)\b/.test(t)
  ) {
    const { restaurants, upcoming } = await call('search_restaurants', {
      include_upcoming: true,
    })
    const open = restaurants
      .filter((r) => r.city === me.profile.city)
      .sort((a, b) => b.rating - a.rating)
    if (!open.length)
      return {
        kind: 'unavailable',
        message: upcoming
          ? `Kitchens in ${me.profile.city} are closed right now. The first ones open at ${new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(new Date(upcoming.opens_at))} IST.`
          : `No kitchens are available in ${me.profile.city} right now.`,
        trace,
      }
    const lines = open
      .slice(0, 5)
      .map((r) => r.name + ': ' + r.open_hours + ' IST')
      .join('; ')
    return {
      kind: 'hours',
      message: `Kitchen hours in ${me.profile.city} (IST): ${lines}.`,
      trace,
    }
  }
  let plan, subject
  const done = (kind, message, extra = {}) => ({
    kind,
    message,
    trace,
    plan,
    subject,
    ...extra,
  })
  try {
    // Relative choices resolve only against the last displayed eligible
    // results, never a fresh guess from the whole catalogue.
    const relative = relativeOffer(t)
    if (relative) {
      const rated = relative.mode === 'highestRated'
      const q = servingCount(relative.quantityWord)
      const shown = Array.isArray(lastPicks) ? lastPicks.slice(0, 8) : []
      if (!shown.length || !q || q > 99)
        return done(
          'clarify',
          'I don’t have an available, eligible dish from your last results to add. Show me options first, then tell me which one to add.',
          { followUp: 'Show me top rated dishes' },
        )
      const { restaurants } = await call('search_restaurants', {})
      const active = restaurants.filter((r) =>
        shown.some((p) => p.restaurant_id === r.id),
      )
      const rows = []
      for (let i = 0; i < active.length; i += 4) {
        const batch = await Promise.all(
          active.slice(i, i + 4).map(async (r) => {
            const { dishes } = await call('get_menu', { restaurant_id: r.id })
            return dishes.map((d) => ({ ...d, r }))
          }),
        )
        rows.push(...batch.flat())
      }
      const saved = mealPreferences(me.profile, me.limits)
      const maximum =
        me.profile.budget == null
          ? Infinity
          : me.profile.budget * 100 - Number(me.profile.exclusive)
      const issues = catalogIssues(rows)
      const eligible = shown
        .map((p) =>
          rows.find((d) => d.id === p.id && d.restaurant_id === p.restaurant_id),
        )
        .filter(
          (d) =>
            d &&
            !issues.has(d.id) &&
            matches(d, { ...saved, spice: undefined }) &&
            serviceHours(d.r.open_hours, new Date())?.open !== false &&
            d.price * q * 105 + 2000 <=
              Math.min(maximum, me.limits.cap ?? Infinity),
        )
      if (!eligible.length)
        return done(
          'clarify',
          rated
            ? 'The highest rated dish from your last results isn’t available with your current diet, allergens or budget. Show me fresh options first.'
            : 'The cheapest dish from your last results isn’t available with your current diet, allergens or budget. Show me fresh options first.',
          { followUp: 'Show me top rated dishes' },
        )
      const score = (d) => (rated ? d.rating : d.price)
      const bestScore = rated
        ? Math.max(...eligible.map(score))
        : Math.min(...eligible.map(score))
      const tied = eligible.filter((d) => score(d) === bestScore)
      if (tied.length > 1)
        return done(
          'clarify',
          rated
            ? 'Several dishes from your last results tie as the highest rated. Which one should I add?'
            : 'Several dishes from your last results tie as the cheapest. Which one should I add?',
          {
            picks: tied.map((d) => ({
              ...d,
              servings: q,
              total_paise: d.price * q * 105 + 2000,
            })),
          },
        )
      const best = tied[0]
      const cartLine = await call('add_to_cart', {
        ...line(best, q),
        grouped: true,
        version: me.cart.version,
      })
      return done('added', '', {
        cart: cartLine,
        added: { id: best.id, quantity: q },
      })
    }
    if (/^make it (one|two|three|\d+)$/.test(t)) {
      const cart = await call('view_cart', { grouped: true })
      if (cart.items.length !== 1)
        return done('clarify', 'Which dish should I change?')
      const term = t.split(' ').pop()
      const q = servingCount(term)
      if (q < 1 || q > 99)
        return done('clarify', 'Please choose between 1 and 99 servings.')
      const updated = await rest(
        '/api/cart',
        'PUT',
        {
          version: cart.version,
          grouped: true,
          items: [line(cart.items[0], q)],
        },
        auth,
      )
      return done('edit', 'Updated your cart.', { cart: updated })
    }
    if (
      /^(something nice|hi|hello|order dinner|order food|dinner|lunch|order|anything)$/.test(
        t,
      )
    )
      return done(
        'clarify',
        'What dish, cuisine or spice level would you like?',
      )
    if (!memory.requested) {
      emit({ progress: 'Genie is understanding your request' })
      try {
        plan = await interpret(t)
      } catch {
        if (
          ![
            'spicy food under ₹300',
            'food within 30 minutes',
            'meals under ₹200',
            'show me top rated dishes',
          ].includes(t)
        )
          return done(
            'retry',
            'The local model is unavailable. Your cart is unchanged. Try again or use a quick suggestion.',
          )
        plan = { tool: 'search_restaurants', query: '', fallback: true }
      }
    }
    if (plan?.tool === 'view_cart' && /cart|bill/.test(t))
      return done('view', 'Here is your cart.', {
        cart: await call('view_cart', { grouped: true }),
      })
    if (
      plan?.tool === 'track_order' &&
      /track|where|status/.test(t) &&
      me.orders.length
    ) {
      const order = await call('track_order', {
        order_id: me.orders[0].order_id,
      })
      return done('track', order.status.replaceAll('_', ' '), { order })
    }
    // Only submit a new cap if the user supplied one in this turn. The server
    // owns per-restaurant approvals and keeps existing limits on other turns.
    const f = requested
    const currentDiet = mealPreferences(me.profile, me.limits).diet
    const meatOnly = currentDiet === 'nonveg'
    const mixed = currentDiet === 'all'
    if (
      (/\bnon[ -]?veg(?:etarian)?\b/.test(t) &&
        /\b(?:veg(?:etarian)?|jain|eggetarian)\b/.test(
          t.replace(/\bnon[ -]?veg(?:etarian)?\b/g, ''),
        )) ||
      (meatOnly && f.diet && f.diet !== 'nonveg') ||
      (!meatOnly && !mixed && f.diet === 'nonveg')
    )
      return done(
        'clarify',
        'That conflicts with your selected diet. Would you like to edit your meal preferences?',
        { followUp: 'Edit preferences' },
      )
    const { floor, ...limitUpdate } = f
    const limits = await rest(
      '/api/limits',
      'PUT',
      { ...limitUpdate, version: me.cart.version },
      auth,
    )
    if (floor != null) limits.floor = floor
    const searchVersion = me.cart.version + 1
    const allergies = new Set([...me.profile.allergens, ...limits.avoid])
    const wanted = foodQuery(memory.query)
    const effective = mealPreferences(me.profile, limits).diet
    const blocked =
      ((allergies.has('egg') || !['all', 'eggetarian'].includes(effective)) &&
        /\beggs?\b/.test(wanted)) ||
      (allergies.has('shellfish') && /prawn|crab|shrimp/.test(wanted)) ||
      (allergies.has('peanut') && /peanut chikki/.test(wanted)) ||
      (!['all', 'nonveg'].includes(effective) &&
        /\b(chicken|mutton|prawns?|crab|fish|meat|rogan josh)\b/.test(wanted))
    if (blocked)
      return done(
        'refuse',
        'That dish conflicts with your diet or exclusions. Would you like another option?',
        { limits },
      )
    const explicit = wanted.match(
      /(?:^|\b(?:order|get(?: me)?|add|want|give me|show me|suggest|for)\s+)(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b(?!\s*(?:rupees|rs|inr|minutes?|mins?))/,
    )
    const servingGroup = t.match(
      /\bfor (one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:people|persons|servings?|portions?)\b/,
    )
    const amountWord = servingGroup?.[1] || explicit?.[1] || 'one'
    const q = servingCount(amountWord)
    if (!q || q > 99)
      return done(
        'clarify',
        'How many servings between 1 and 99 would you like?',
        { limits },
      )
    const request = memory.query
      .replace(
        /\b(?:from (?:an? )?|at (?:an? )?)?(?:another|different|other) restaurants?\b/g,
        '',
      )
      .trim()
    const named = foodQuery(request)
      .match(/\bfrom (.+?)(?:,|$)/)?.[1]
      ?.trim()
    const { restaurants, availability, upcoming } = await call(
      'search_restaurants',
      {
        include_upcoming: true,
        ...((me.basket ?? me.cart).items.length ? {} : { explain_servings: q }),
      },
    )
    const maximum =
      me.profile.budget == null
        ? Infinity
        : me.profile.budget * 100 - Number(me.profile.exclusive)
    const cap = Math.min(limits.cap ?? Infinity, maximum)
    const heat = spiceLabels[limits.spice]?.toLowerCase()
    const etaLimit = limits.eta || me.profile.max_eta
    const rangeFloor = limits.floor ?? floor
    const constraints = [
      heat,
      rangeFloor != null && 'at least ' + money(rangeFloor),
      Number.isFinite(cap) && capLabel(cap),
      etaLimit && 'within ' + etaLimit + ' min',
      effective !== 'all' && effective,
      allergies.size > 0 && 'your exclusions',
    ]
      .filter(Boolean)
      .join(', ')
    const retryHeat = limits.spice === 2 ? 'Show spicy food' : null
    const conflict = (reason, message, options = {}) =>
      done('clarify', message, {
        limits,
        conflict: { reason, quantity: q, availability },
        ...options,
      })
    const city = me.profile.city
    const minimum = availability?.minimum_total_paise
    const dessert = /\bdesserts?\b/.test(t)
    const tooSlowForBudget =
      etaLimit && availability?.fastest_in_budget > etaLimit && !named
    if (minimum != null && minimum > cap && !named) {
      const requested = dessert
        ? 'a dessert'
        : q === 1
          ? 'a meal'
          : `${q} servings`
      const boundary =
        cap % 100 === 99
          ? 'under ' + money(cap + 1)
          : 'at or below ' + money(cap)
      const followUp =
        q > 1
          ? 'Show me one serving'
          : minimum <=
              (me.profile.budget ?? Infinity) * 100 -
                Number(me.profile.exclusive)
            ? 'Show meals under ₹' + (Math.floor(minimum / 100) + 1)
            : null
      const question =
        q > 1
          ? 'Bills above ₹2,000 also need a second confirmation. Would you like to see options for one serving?'
          : 'Would you like to review your budget or try another time?'
      const timeNote =
        tooSlowForBudget
          ? ` The fastest dish in that budget takes about ${availability.fastest_in_budget} minutes, so it also misses your ${etaLimit}-minute delivery limit.`
          : etaLimit && availability?.cheapest_on_time_paise != null && availability.cheapest_on_time_paise > cap
            ? ` The lowest total within ${etaLimit} minutes is ${money(availability.cheapest_on_time_paise)}, so the budget and delivery time both block a match.`
            : ''
      return conflict(
        'PRICE_FLOOR',
        `I can’t find ${requested} in ${city} ${boundary}. The lowest total for ${q} ${q === 1 ? 'serving' : 'servings'} of any eligible dish is ${money(minimum)}, including delivery and tax.${timeNote} ${question}`,
        { followUp },
      )
    }
    if (
      etaLimit &&
      availability?.fastest_in_budget > etaLimit &&
      availability.cheapest_on_time_paise > cap &&
      !named
    ) {
      const food = heat ? heat + ' meal' : 'meal'
      return conflict(
        'TIME_AND_PRICE',
        `The fastest ${food} within ${capLabel(cap)} takes about ${availability.fastest_in_budget} minutes, and the lowest total within ${etaLimit} minutes is ${money(availability.cheapest_on_time_paise)}. Both the budget and delivery time block a match. Would you prefer a longer wait or a higher budget?`,
        {
          followUp: `Show meals within ${availability.fastest_in_budget} minutes`,
        },
      )
    }
    const opening =
      upcoming &&
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(upcoming.opens_at)) + ' IST'
    const closed = `Kitchens in ${city} are closed right now. The first ones open at ${opening}.`
    if (upcoming && etaLimit)
      return done(
        'unavailable',
        closed + ' Check delivery times once they open.',
        { limits },
      )
    if (!upcoming && !restaurants.length && !named) {
      return done(
        'unavailable',
        `No open kitchen in ${city} has a match${constraints ? ' for ' + constraints : ''}. Try another time or review your preferences.`,
        { limits },
      )
    }
    const basket = me.basket ?? me.cart
    const current = new Set(basket.items.map((d) => d.restaurant_id))
    const otherOnly = /\b(?:another|different|other) restaurants?\b/.test(t)
    const matchesRestaurant = (r) =>
      (!named || r.name.toLowerCase() === named) &&
      (!otherOnly || !current.has(r.id))
    const active = restaurants.filter(matchesRestaurant)
    if (!upcoming && named && !active.length) {
      return conflict(
        'RESTAURANT_UNAVAILABLE',
        `I can’t find “${named}” among the available kitchens in ${city}. ` +
          (restaurants.length
            ? 'Would you like to see dishes from other restaurants?'
            : 'Would you like to check the restaurant name or delivery city?'),
        { followUp: restaurants.length ? 'Show me top rated dishes' : null },
      )
    }
    const rows = []
    for (const { restaurant: r, dishes } of upcoming?.menus ?? []) {
      if (matchesRestaurant(r)) rows.push(...dishes.map((d) => ({ ...d, r })))
    }
    for (let i = 0; i < active.length; i += 4) {
      const batch = await Promise.all(
        active.slice(i, i + 4).map(async (r) => {
          const { dishes } = await call('get_menu', { restaurant_id: r.id })
          return dishes.map((d) => ({ ...d, r }))
        }),
      )
      rows.push(...batch.flat())
    }
    let query = foodQuery(request.replace(/\bfrom [^,]+/, ''))
      .replace(/\b(biryani|dosa|roll|paratha|idli|thali)s\b/g, '$1')
      .replace(/dessert\b/g, 'desserts')
    const carry = carriedSubject(t, previousSubject)
    if (
      carry &&
      !memory.requested &&
      !foodTerms(query).length &&
      (f.spice || f.eta || f.cap || /\b(?:fast|cheap|quick)\b/.test(t)) &&
      !/\b(?:order|add|get me|other|another|different|top rated|food|meals?|options|suggest|recommend)\b/.test(
        t,
      )
    )
      query += ' ' + carry
    subject = foodTerms(query).join(' ').slice(0, 120)
    const dishWord =
      /\b(?:biryani|chicken|prawn|paneer|mutton|roll|dosa|rice|salad|noodles|brownie|paratha|idli|vada|thali|manchurian|bhaji|egg|fish|crab|medu|sambar|masala|pepper|butter|tikka|fried|lemon|jeera|kadai|curry|pao|kung|dum|mysore|schezwan|hakka|chettinad|grilled|rasmalai|chikki|chole|jamun)\b/g
    const required = query.match(dishWord) || []
    // Multiple dishes in one request stay separate: each requested dish is
    // matched on its own terms and kept distinct in the results.
    const groups = query
      .split(/\s*(?:,|\band\b)\s*/)
      .map((part) => [...new Set(part.match(dishWord) || [])])
      .filter((words) => words.length)
    const multi = groups.length > 1
    const exact = (d) => {
      const words = d.name.toLowerCase().split(/\W+/)
      return multi
        ? groups.some((g) => g.every((w) => words.includes(w)))
        : required.every((w) => words.includes(w))
    }
    let ranked = rank(rows, query, limits, multi ? groups : null).filter(exact)
    // "Other restaurants" excludes previously shown kitchens when alternatives
    // exist, not just the restaurants already in the cart.
    if (otherOnly && shownRestaurants.length) {
      const fresh = ranked.filter(
        (d) => !shownRestaurants.includes(d.r.id),
      )
      if (fresh.length) ranked = fresh
    }
    if (
      !ranked.length &&
      required.length &&
      plan?.tool === 'search_restaurants' &&
      !/allerg|without|free|avoid|exclude|no |instead|except|not |\bor\b/.test(
        t,
      )
    ) {
      const modelTerms = plan.query.toLowerCase().match(/[a-z]+/g) || []
      if (
        required.every((w) => modelTerms.includes(w)) &&
        modelTerms.every((w) => t.includes(w))
      ) {
        ranked = rank(rows, plan.query, limits, multi ? groups : null).filter(exact)
      }
    }
    const keywords = (plan?.query ?? '')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2 && t.includes(w))
    const relevance = (d) =>
      keywords.filter((w) => d.name.toLowerCase().includes(w)).length
    if (!/\b(?:cheap(?:est)?|fast(?:est)?|quick|top|rated|budget)\b/.test(t))
      ranked.sort((a, b) => relevance(b) - relevance(a))
    const suggestionOnly =
      !!servingGroup && !/^(?:add|order|place|book)\b/.test(t)
    const draft =
      !suggestionOnly &&
      (/^(order|get me|add)\b/.test(t) ||
        /\bfor (two|three|\d+)\b/.test(wanted))
    // Only promote familiar meals while browsing. Never let history choose
    // what an explicit add command puts in a cart or change a requested sort.
    const promote =
      (!draft || memory.requested) &&
      !/\b(?:cheap(?:est)?|fast(?:est)?|quick|top|rated|budget|best)\b/.test(t)
    let selected = memory
      .rank(ranked, promote)
      .filter((d) => d.price * q * 105 + 2000 <= cap)
      .filter(
        (d, i, a) =>
          a.findIndex(
            (x) => x.name === d.name && x.restaurant_id === d.restaurant_id,
          ) === i,
      )
    if (multi && groups.length > 1) {
      // Keep each requested dish in the suggestions instead of letting one
      // highly rated dish fill every slot.
      const words = (d) => d.name.toLowerCase().split(/\W+/)
      const firstPerDish = groups
        .map((group) =>
          selected.find((d) => group.every((w) => words(d).includes(w))),
        )
        .filter(Boolean)
      selected = [
        ...new Map(
          [...firstPerDish, ...selected].map((d) => [
            d.restaurant_id + '/' + d.id,
            d,
          ]),
        ).values(),
      ]
    }
    const picks = selected
      .slice(0, upcoming ? 3 : 4)
      .map((d) => ({
        ...d,
        servings: q,
        total_paise: d.price * q * 105 + 2000,
      }))
    if (memory.requested && !picks.length)
      return done(
        'clarify',
        (upcoming ? closed + ' ' : '') +
          'Your recent dishes aren’t available with these filters. Would you like to browse other meals?',
        { limits, followUp: 'Show me top rated dishes' },
      )
    // Keep browsing separate from all cart actions, even for "order" requests.
    if (upcoming && picks.length) {
      return done(
        'upcoming',
        (tanglish
          ? `${city} la indha options irukku. `
          : `Here are some options for ${city}. `) +
          `The first kitchens open at ${opening}. Prices include tax and delivery.`,
        { limits, previews: picks, opening },
      )
    }
    if (!picks.length) {
      const excluded =
        allergies.size &&
        /\b(?:allerg\w*|without|free|exclude|avoid|no|intolerant)\b/.test(t)
      if (dessert || required.length || subject) {
        // A fallback must be selected explicitly. Never substitute it in a draft.
        const alternatives = rank(rows, '', limits)
          .filter((d) => !dessert || d.r.cuisine !== 'Desserts')
          .filter((d) => d.price * 105 * q + 2000 <= cap)
          .sort((a, b) => {
            const score = (d) =>
              required.filter((w) => d.name.toLowerCase().includes(w)).length
            return score(b) - score(a)
          })
          .filter((d, i, all) => all.findIndex((x) => x.name === d.name) === i)
          .slice(0, 2)
          .map((d) => ({
            ...d,
            servings: q,
            total_paise: d.price * 105 * q + 2000,
          }))
        const label = dessert ? 'a dessert' : subject || required.join(' ')
        const question = alternatives.length
          ? `Would you like one of these alternatives? Prices include delivery and tax for ${q} ${q === 1 ? 'serving' : 'servings'}.`
          : 'Would you like to try a different dish?'
        const reason = ranked.length
          ? `${q} servings of ${label} would exceed ${money(cap)} including delivery and tax` +
            (etaLimit && availability?.fastest_in_budget > etaLimit
              ? `, and those options also take longer than ${etaLimit} minutes.`
              : etaLimit && availability?.cheapest_on_time_paise > cap
                ? `, and the lowest total within ${etaLimit} minutes is ${money(availability.cheapest_on_time_paise)}.`
                : '.')
          : `I couldn’t find ${label} in ${city}${constraints ? ' with these filters (' + constraints + ')' : ''}.` +
            (etaLimit && Number.isFinite(cap)
              ? ` Budget (${capLabel(cap)}) and delivery time (${etaLimit} minutes) are both checked, including tax and delivery.`
              : '')
        if (upcoming)
          return done('upcoming', closed + ' ' + reason + ' ' + question, {
            limits,
            previews: alternatives,
            opening,
            followUp: alternatives.length ? undefined : retryHeat,
          })
        // An ingredient exclusion is never a filter to negotiate away. Refuse
        // the original request and only offer separately selectable matches.
        if (excluded)
          return done(
            'refuse',
            reason +
              ' I won’t add anything. ' +
              question +
              (alternatives.length
                ? ' Check ingredients with the restaurant.'
                : ''),
            { limits, picks: alternatives.length ? alternatives : undefined },
          )
        return conflict(
          'DISH_UNAVAILABLE',
          reason + ' ' + question,
          alternatives.length
            ? { picks: alternatives }
            : { followUp: retryHeat },
        )
      }
      if (excluded) {
        return done(
          'refuse',
          'I couldn’t find a matching meal that satisfies your exclusions and limits. I won’t add anything. Would you like to try another dish?',
          { limits },
        )
      }
      const otherHeat =
        heat &&
        rows.some(
          (d) =>
            matches(d, { ...limits, spice: undefined }) &&
            d.price * 105 * q + 2000 <= cap,
        )
      const blockers = [
        Number.isFinite(cap) &&
          'the budget of ' + capLabel(cap) + ' (including tax and delivery)',
        etaLimit && 'delivery within ' + etaLimit + ' minutes',
        heat && 'the ' + heat + ' spice level',
      ].filter(Boolean)
      return done(
        'unavailable',
        (upcoming ? closed + ' ' : '') +
          (otherHeat
            ? `Nothing fits at the ${heat} spice level. Would you like to try a different spice level?`
            : `No options in ${city} match ${constraints || 'this request'}.` +
              (blockers.length
                ? ' ' + blockers.join(' and ') + ' block a match.'
                : '') +
              ' Would you like to adjust the filters?'),
        { limits, followUp: retryHeat },
      )
    }
    if (suggestionOnly)
      return done(
        'suggest',
        `Here are some ideas for ${q} ${q === 1 ? 'person' : 'people'}. Prices include tax and delivery for ${q} ${q === 1 ? 'serving' : 'servings'}. Nothing was added to your cart.`,
        { picks, limits },
      )
    if (memory.requested || (!draft && picks.some((d) => d.recentOrders)))
      return done(
        'suggest',
        (memory.requested
          ? 'Here’s what you can order again. Pick a dish to add it.'
          : 'I’ve marked dishes you ordered before that fit this search.') +
          ' Prices include tax and delivery for ' +
          (q === 1 ? 'one serving.' : q + ' servings.') +
          (allergies.size ? ' Check ingredients with the restaurant.' : ''),
        { picks, limits },
      )
    if (
      draft &&
      !/\b(show|suggest|recommend|list|find|browse|options|menu|don.t|do not|never|without confirmation)\b/.test(
        t,
      )
    ) {
      const adding = /^add\b/.test(t)
      if (!adding && current.size && !current.has(picks[0].restaurant_id))
        return done(
          'suggest',
          'Add a dish from another restaurant to the same bill. Each kitchen has its own delivery fee and arrival time.',
          { picks, limits },
        )
      const nextTotal =
        basket.total_paise +
        picks[0].price * q * 105 +
        (current.has(picks[0].restaurant_id) ? 0 : 2000)
      if (
        nextTotal > maximum ||
        (nextTotal > cap &&
          ![...current, picks[0].restaurant_id].every((id) =>
            limits.profile_budget_for?.includes(id),
          ))
      )
        return done(
          'suggest',
          'This dish fits your search, but adding it would put the full bill over your limit. Select Add to review the new total.',
          { picks: [picks[0]], limits },
        )
      const cart = await call('add_to_cart', {
        ...line(picks[0], q),
        grouped: true,
        version: searchVersion,
      })
      if (adding)
        return done('added', '', {
          cart,
          limits,
          added: { id: picks[0].id, quantity: q },
        })
      const quote = await call('preview_order', {
        version: cart.version,
        grouped: true,
      })
      return done(
        'preview',
        'Review your full bill before confirming your order.',
        { cart, quote, limits },
      )
    }
    return done(
      'suggest',
      (tanglish
        ? 'Idho, unga ' + (heat ? heat + ' ' : '') + 'picks! '
        : 'Here are my picks. ') +
        'Prices include tax and delivery for ' +
        (q === 1 ? 'one serving.' : q + ' servings.') +
        (allergies.size ? ' Check ingredients with the restaurant.' : ''),
      { picks, limits },
    )
  } finally {
    await client.close()
  }
}
