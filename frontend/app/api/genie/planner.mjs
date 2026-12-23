import { connect, rest } from './client.mjs'
import { normalizeRequest } from '../../language.mjs'
import { preferences } from './preferences.mjs'
import {
  exclusionClarification,
  foodQuery,
  mealPreferences,
  parse,
  matches,
  rank,
  line,
  money,
} from '../../agent.mjs'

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
    const cart = [me.cart, ...me.drafts].find(
      (b) => b.items[0]?.restaurant_id === r.id,
    )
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
          cart?.items.find((line) => line.id === d.id)?.quantity ?? 0
        const subtotal = (cart?.subtotal_paise ?? 0) + d.price * servings * 100
        return (
          existing + servings <= 99 &&
          d.total_paise <= cap &&
          subtotal + Math.floor(subtotal / 20) + 2000 <= maximum
        )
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

export async function runTurn(auth, text, emit = () => {}, version) {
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
      message: 'What positive budget or delivery time should I use?',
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
  let plan
  const done = (kind, message, extra = {}) => ({
    kind,
    message,
    trace,
    plan,
    ...extra,
  })
  try {
    if (/^make it (one|two|three|\d+)$/.test(t)) {
      const cart = await call('view_cart')
      if (cart.items.length !== 1)
        return done('clarify', 'Which dish should I change?')
      const term = t.split(' ').pop()
      const q = { one: 1, two: 2, three: 3 }[term] ?? Number(term)
      if (q < 1 || q > 99)
        return done('clarify', 'Please choose between 1 and 99 servings.')
      const updated = await rest(
        '/api/cart',
        'PUT',
        { version: cart.version, items: [line(cart.items[0], q)] },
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
      emit({ progress: 'Qwen · understanding your request' })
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
        cart: await call('view_cart'),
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
    const limits = await rest(
      '/api/limits',
      'PUT',
      { ...f, version: me.cart.version },
      auth,
    )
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
      /(?:^|\b(?:order|get(?: me)?|add|want|give me|show me|suggest|for)\s+)(one|two|three|\d+)\b(?!\s*(?:rupees|rs|inr|minutes?|mins?))/,
    )
    const amount = explicit?.[1] || 'one'
    const q = { one: 1, two: 2, three: 3 }[amount] ?? Number(amount)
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
        ...(me.cart.items.length ? {} : { explain_servings: q }),
      },
    )
    const maximum =
      me.profile.budget == null
        ? Infinity
        : me.profile.budget * 100 - Number(me.profile.exclusive)
    const cap = Math.min(limits.cap ?? Infinity, maximum)
    const conflict = (reason, message, options = {}) =>
      done('clarify', message, {
        limits,
        conflict: { reason, quantity: q, availability },
        ...options,
      })
    const city = me.profile.city
    const minimum = availability?.minimum_total_paise
    const dessert = /\bdesserts?\b/.test(t)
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
      return conflict(
        'PRICE_FLOOR',
        `I can’t find ${requested} in ${city} ${boundary}. The lowest total for ${q} ${q === 1 ? 'serving' : 'servings'} of any eligible dish is ${money(minimum)}, including delivery and tax. ${question}`,
        { followUp },
      )
    }
    if (
      limits.eta &&
      availability?.fastest_in_budget > limits.eta &&
      availability.cheapest_on_time_paise > cap &&
      !named
    ) {
      const food = limits.spice === 1 ? 'spicy meal' : 'meal'
      return conflict(
        'TIME_AND_PRICE',
        `The fastest ${food} in budget takes about ${availability.fastest_in_budget} minutes. The lowest total within ${limits.eta} minutes is ${money(availability.cheapest_on_time_paise)}. Would you prefer a longer wait or a higher budget?`,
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
    if (upcoming && (limits.eta || me.profile.max_eta))
      return done(
        'unavailable',
        closed + ' Check delivery times once they open.',
        { limits },
      )
    if (!upcoming && !restaurants.length && !named) {
      return done(
        'unavailable',
        `I couldn’t find a meal in ${city} that fits your filters. Try a different delivery time or review your preferences.`,
        { limits },
      )
    }
    const current = me.cart.items[0]?.restaurant_id
    const otherOnly = /\b(?:another|different|other) restaurants?\b/.test(t)
    const matchesRestaurant = (r) =>
      (!named || r.name.toLowerCase() === named) &&
      (!otherOnly || r.id !== current)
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
    const query = foodQuery(request.replace(/\bfrom [^,]+/, ''))
      .replace(/\b(biryani|dosa|roll|paratha|idli|thali)s\b/g, '$1')
      .replace(/dessert\b/g, 'desserts')
    const required =
      query.match(
        /\b(?:biryani|chicken|prawn|paneer|mutton|roll|dosa|rice|salad|noodles|brownie|paratha|idli|vada|thali|manchurian|bhaji|egg|fish|crab|medu|sambar|masala|pepper|butter|tikka|fried|lemon|jeera|kadai|curry|pao|kung|dum|mysore|schezwan|hakka|chettinad|grilled|rasmalai|chikki|chole|jamun)\b/g,
      ) || []
    const exact = (d) =>
      required.every((w) => d.name.toLowerCase().split(/\W+/).includes(w))
    let ranked = rank(rows, query, limits).filter(exact)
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
        ranked = rank(rows, plan.query, limits).filter(exact)
      }
    }
    const keywords = (plan?.query ?? '')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2 && t.includes(w))
    const relevance = (d) =>
      keywords.filter((w) => d.name.toLowerCase().includes(w)).length
    if (
      !upcoming &&
      plan?.tool === 'clarify' &&
      !ranked.length &&
      !required.length &&
      !limits.avoid.length &&
      !limits.diet &&
      !limits.cap &&
      !limits.eta
    )
      return done('clarify', 'What kind of dish would you like?', { limits })
    if (!/\b(?:cheap(?:est)?|fast(?:est)?|quick|top|rated|budget)\b/.test(t))
      ranked.sort((a, b) => relevance(b) - relevance(a))
    const saved = new Map(
      (me.drafts ?? []).map((b) => [b.items[0].restaurant_id, b]),
    )
    const separate = (d) =>
      (current && d.restaurant_id !== current) || saved.has(d.restaurant_id)
    const draft =
      /^(order|get me|add)\b/.test(t) || /\bfor (two|three|\d+)\b/.test(wanted)
    // Only promote familiar meals while browsing. Never let history choose
    // what an explicit add command puts in a cart or change a requested sort.
    const promote =
      (!draft || memory.requested) &&
      !/\b(?:cheap(?:est)?|fast(?:est)?|quick|top|rated|budget|best)\b/.test(t)
    const picks = memory
      .rank(ranked, promote)
      .filter((d) => {
        const subtotal =
          (d.restaurant_id === current ? me.cart : saved.get(d.restaurant_id))
            ?.subtotal_paise || 0
        const value = subtotal + d.price * 100 * q
        // The requested price filters each suggestion. Crossing it with a
        // combined bill requires a separate decision before an actual edit.
        return (
          d.price * q * 105 + 2000 <= cap &&
          value + value / 20 + 2000 <= maximum
        )
      })
      .filter(
        (d, i, a) =>
          a.findIndex(
            (x) => x.name === d.name && x.restaurant_id === d.restaurant_id,
          ) === i,
      )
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
    if (upcoming) {
      if (!picks.length)
        return done(
          'unavailable',
          closed +
            ' I found no matches on those menus with your current filters.',
          { limits },
        )
      return done(
        'upcoming',
        `Kitchens in ${city} are closed until ${opening}. Here’s what you can get then, including tax and delivery. Search again when they open to order.`,
        { limits, previews: picks, opening },
      )
    }
    if (!picks.length) {
      if (!me.cart.items.length && (dessert || required.length)) {
        // A fallback must be selected explicitly. Never substitute it in a draft.
        const alternatives = rank(rows, '', limits)
          .filter((d) => !dessert || d.r.cuisine !== 'Desserts')
          .filter((d) => !required.length || !exact(d))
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
        const label = dessert ? 'a dessert' : required.join(' ')
        const question = alternatives.length
          ? `Would you like one of these alternatives? Prices include delivery and tax for ${q} ${q === 1 ? 'serving' : 'servings'}.`
          : 'Would you like to try a different dish?'
        return conflict(
          'DISH_UNAVAILABLE',
          `I couldn’t find ${label} that fits your request in ${city}. ${question}`,
          alternatives.length ? { picks: alternatives } : {},
        )
      }
      if (allergies.size && /allerg|without|free|exclude|avoid|no /.test(t)) {
        return done(
          'refuse',
          'I couldn’t find a matching meal that satisfies your exclusions and limits. I won’t add anything. Would you like to try another dish?',
          { limits },
        )
      }
      const high =
        ranked.length && ranked.every((d) => d.price * q * 105 + 2000 > 200000)
      return done(
        'unavailable',
        high
          ? 'This exceeds your budget and ₹2,000. A higher budget and two approvals would be required.'
          : 'No exact match for your request within current limits. Would you like to change the dish, budget or delivery time?',
        { limits },
      )
    }
    if (memory.requested || (!draft && picks.some((d) => d.recentOrders)))
      return done(
        'suggest',
        (memory.requested
          ? 'Here’s what you can order again. Pick a dish to add it.'
          : 'I’ve marked dishes you ordered before that fit this search.') +
          ' Prices include tax and delivery for ' +
          (q === 1 ? 'one serving.' : q + ' servings.') +
          (allergies.size ? ' Check ingredients with the restaurant.' : '') +
          (picks.some(separate)
            ? ' Each restaurant checks out separately.'
            : ''),
        { picks, limits },
      )
    if (
      draft &&
      !/\b(show|suggest|recommend|list|find|browse|options|menu|don.t|do not|never|without confirmation)\b/.test(
        t,
      )
    ) {
      if (separate(picks[0]))
        return done(
          'suggest',
          'Each restaurant has its own bill. Select a dish to switch restaurants and keep your other selections.',
          { picks, limits },
        )
      const nextSubtotal = me.cart.subtotal_paise + picks[0].price * q * 100
      if (
        nextSubtotal + nextSubtotal / 20 + 2000 > cap &&
        !limits.profile_budget_for?.includes(current)
      )
        return done(
          'suggest',
          'This dish fits your search, but adding it would put the full bill over your limit. Select Add to review the new total.',
          { picks: [picks[0]], limits },
        )
      const cart = await call('add_to_cart', {
        ...line(picks[0], q),
        version: searchVersion,
      })
      const quote = await call('preview_order', { version: cart.version })
      return done(
        'preview',
        'Review this simulated order. Say “yes” to confirm.',
        { cart, quote, limits },
      )
    }
    return done(
      'suggest',
      allergies.size
        ? 'These options passed the listed exclusions. Check ingredients with the restaurant.'
        : 'Here are my picks. Prices include tax and delivery for ' +
            (q === 1 ? 'one serving.' : q + ' servings.') +
            (picks.some(separate)
              ? ' Each restaurant checks out separately.'
              : ''),
      { picks, limits },
    )
  } finally {
    await client.close()
  }
}
