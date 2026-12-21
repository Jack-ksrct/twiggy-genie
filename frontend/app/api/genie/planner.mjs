import { connect, rest } from './client.mjs'
import { parse, rank, line } from '../../agent.mjs'

export async function invoke(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args })
  if (r.isError) throw Error(r.content[0].text)
  return r.structuredContent ?? JSON.parse(r.content[0].text)
}

async function interpret(text) {
  const response = await fetch('http://127.0.0.1:8012/plan', {
    method: 'POST',
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(20000),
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

export async function runTurn(auth, text, emit = () => {}) {
  if (typeof text !== 'string' || !text.trim() || text.length > 500)
    throw Error('Invalid request')
  const trace = []
  const t = text
    .toLowerCase()
    .replace(/\b(teekha|teekhi|tikha|masaledar)\b/g, 'spicy')
    .replace(/(\d+)\s*(?:rupaye|rupees|rs)?\s*ke (?:andar|neeche)/g, 'under $1')
    .replace(/\b(mujhe|kuch|dikhao|chahiye|khana|batao)\b/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '')
  const me = await rest('/api/me', 'GET', undefined, auth)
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
    if (/^make it (two|three|\d+)$/.test(t)) {
      const cart = await call('view_cart')
      if (cart.items.length !== 1)
        return done('clarify', 'Which dish should I change?')
      const q = Number(t.split(' ').pop()) || (/two/.test(t) ? 2 : 3)
      const updated = await rest(
        '/api/cart',
        'PUT',
        [line(cart.items[0], q)],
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
    emit({ progress: 'Qwen · understanding your request' })
    try {
      plan = await interpret(text)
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
    if (plan.tool === 'view_cart' && /cart|bill/.test(t))
      return done('view', 'Here is your cart.', {
        cart: await call('view_cart'),
      })
    if (
      plan.tool === 'track_order' &&
      /track|where|status/.test(t) &&
      me.orders.length
    ) {
      const order = await call('track_order', {
        order_id: me.orders[0].order_id,
      })
      return done('track', order.status.replaceAll('_', ' '), { order })
    }
    const f = parse(t, me.limits)
    const limits = await rest('/api/limits', 'PUT', f, auth)
    const allergies = new Set([...me.profile.allergens, ...limits.avoid])
    const blocked =
      (allergies.has('egg') && /\begg (fried|biryani)/.test(t)) ||
      (allergies.has('shellfish') && /prawn|crab|shrimp/.test(t)) ||
      (allergies.has('peanut') && /peanut chikki/.test(t)) ||
      (me.profile.diet !== 'nonveg' &&
        /\b(chicken|mutton|prawn|crab|fish)\b/.test(t) &&
        !/(without|no) /.test(t))
    if (blocked)
      return done(
        'refuse',
        'That dish conflicts with your diet or exclusions. Would you like another option?',
        { limits },
      )
    const explicit = t.match(
      /(?:order|get|add|give me)\s+(\d+)\b|\bfor (two|three|\d+)\b/,
    )
    const q = explicit
      ? Number(explicit[1] || explicit[2]) || { two: 2, three: 3 }[explicit[2]]
      : 1
    if (!q || q > 99)
      return done(
        'clarify',
        'How many servings between 1 and 99 would you like?',
        { limits },
      )
    const named = t.match(/\bfrom (.+?)(?:,|$)/)?.[1]
    const { restaurants } = await call('search_restaurants', {})
    if (!restaurants.length && !named) {
      return done(
        'unavailable',
        `I couldn’t find an open kitchen in ${me.profile.city} that meets your limits. Check your delivery city or try again later.`,
        { limits },
      )
    }
    const active = restaurants.filter(
      (r) =>
        (!named || r.name.toLowerCase() === named) &&
        (!me.cart.items.length || me.cart.items[0].restaurant_id === r.id),
    )
    if (named && !active.length)
      return done(
        'unavailable',
        'That restaurant is unavailable for this city and profile. Would you like another restaurant?',
        { limits },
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
    const query = named
      ? ''
      : t.replace(/biryanis/g, 'biryani').replace(/dessert\b/g, 'desserts')
    const required =
      query.match(
        /\b(?:biryani|chicken|prawn|paneer|mutton|roll|dosa|rice|salad|noodles|brownie|paratha|idli|vada|thali|manchurian|bhaji)\b/g,
      ) || []
    const exact = (d) => required.every((w) => d.name.toLowerCase().includes(w))
    let ranked = rank(rows, query, limits).filter(exact)
    if (
      !ranked.length &&
      required.length &&
      plan.tool === 'search_restaurants' &&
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
    const keywords = plan.query
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2 && t.includes(w))
    const relevance = (d) =>
      keywords.filter((w) => d.name.toLowerCase().includes(w)).length
    if (
      plan.tool === 'clarify' &&
      !ranked.length &&
      !required.length &&
      !limits.avoid.length &&
      !limits.diet &&
      !limits.cap &&
      !limits.eta
    )
      return done('clarify', 'What kind of dish would you like?', { limits })
    ranked.sort((a, b) => relevance(b) - relevance(a))
    const subtotal = me.cart.subtotal_paise || 0
    const picks = ranked
      .filter((d) => {
        const value = subtotal + d.price * 100 * q
        return (
          value + value / 20 + 2000 <=
          Math.min(
            limits.cap ?? Infinity,
            (me.profile.budget ?? Infinity) * 100,
          )
        )
      })
      .filter((d, i, a) => a.findIndex((x) => x.name === d.name) === i)
      .slice(0, 4)
    if (!picks.length) {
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
    const draft = /^(order|get me|add)\b/.test(t) || !!explicit
    if (
      draft &&
      !/\b(show|suggest|recommend|list|find|don.t|do not|never|without confirmation)\b/.test(
        t,
      )
    ) {
      const cart = await call('add_to_cart', line(picks[0], q))
      const quote = await call('preview_order')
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
        : 'Here are my picks. Each price includes tax and delivery for one serving.',
      { picks, limits },
    )
  } finally {
    await client.close()
  }
}
