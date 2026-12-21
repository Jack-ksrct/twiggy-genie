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
export const diets = {
  veg: 'Vegetarian',
  nonveg: 'Non-veg',
  eggetarian: 'Eggetarian',
  jain: 'Jain',
}
export const money = (p) =>
  '₹' + (p % 100 ? (p / 100).toFixed(2) : String(p / 100))
export const line = (d, q) => ({
  dish_id: d.id,
  restaurant_id: d.restaurant_id,
  quantity: q,
})

export async function api(token, name, args, onRow) {
  const response = await fetch('/api/genie', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, args }),
  })
  if (!response.ok) throw Error((await response.json()).error)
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

export function parse(text, previous) {
  const t = text.toLowerCase()
  const limit = t.match(
    /(under|below|up to|within|budget|less than)\s*(?:rs\.?|₹)?\s*(\d+)(?!\d|\s*min)/,
  )
  const mins = t.match(/(\d+)\s*min/)
  const exclusions = {
    peanut: /peanut|groundnut/,
    tree_nut: /cashew|kaju|tree nut|almond|badam|walnut|pista/,
    egg: /\beggs?\b/,
    soy: /soy/,
    gluten: /gluten/,
    dairy: /dairy|milk|lactose/,
    shellfish: /shellfish|prawn|shrimp|crab/,
  }
  const avoid = new Set(previous.avoid)
  if (/no |without|allerg|free|avoid|exclude/.test(t))
    for (const [key, re] of Object.entries(exclusions))
      if (re.test(t)) avoid.add(key)
  return {
    ...previous,
    avoid: [...avoid],
    cap: limit
      ? Number(limit[2]) * 100 - (/under|below|less/.test(limit[1]) ? 1 : 0)
      : previous.cap,
    eta: mins ? Number(mins[1]) : previous.eta,
    diet: /jain/.test(t)
      ? 'jain'
      : /\bveg(etarian)?\b/.test(t) && !/non.?veg/.test(t)
        ? 'veg'
        : previous.diet,
    spice: /less spicy|mild|not spicy/.test(t)
      ? -1
      : /spicy|hot/.test(t)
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
    (!f.diet || (d.veg_type === 'veg' && !d.allergens.includes('egg'))) &&
    (f.diet !== 'jain' || d.jain_friendly) &&
    (f.spice === 1
      ? d.spice_level >= 4
      : f.spice === -1
        ? d.spice_level <= 2
        : true)
  )
}
export function rank(rows, text, f) {
  const t = text.toLowerCase()
  const terms = t
    .replace(/[^a-z ]/g, ' ')
    .split(/ +/)
    .filter(
      (w) =>
        w.length > 2 &&
        !/^(the|and|for|from|something|under|within|vegetarian|veg|spicy|mild|less|not|with|without|peanuts?|gluten|dairy|soy|nuts|egg|allergic|order|minutes?|mins?|want|show|find|some|food|near|meals?|light|nice|whatever|they|recommendations?|office|quick|fast|delivery|best|top|rated|dinner|lunch|breakfast|please|recommend|options?|that|arrives?|the|in|am|get|delivered|popular|budget|friendly|anything|surprise|than|below|jain|non|free|highly|rating|cheapest|cheap|today|craving|looking|can|you|get|give|avoid|more|make|two|one|servings?|dishes|what|good|around|time|fastest)$/.test(
          w,
        ),
    )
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
