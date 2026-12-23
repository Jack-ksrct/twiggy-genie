// Read the authenticated /api/me result, newest first. Never trust history
// supplied by a chat message, or use a historical price or serving count.
export function preferences(orders, text) {
  const last =
    /\b(?:(?:repeat |reorder |show )?(?:my |the )?(?:last|previous) order|same as last time|repeat (?:my )?order|order again|reorder)\b/
  const usual =
    /\b(?:(?:my |the )?usual(?:s| order)?|(?:my |past |previous )orders? again|(?:my |past |previous )favo[u]?rites?)\b/
  const tracking = /\b(?:track|where|status)\b/.test(text)
  const pattern = tracking
    ? null
    : last.test(text)
      ? last
      : usual.test(text)
        ? usual
        : null
  const recent = orders
    .slice(0, 10)
    .filter((order) => !order.cancelled && order.status !== 'CANCELLED')
  const matches = new Map()
  for (const [age, order] of (pattern === last
    ? recent.slice(0, 1)
    : recent
  ).entries()) {
    const seen = new Set()
    for (const item of order.receipt.items) {
      const key = item.restaurant_id + '/' + item.id
      if (seen.has(key)) continue
      seen.add(key)
      const entry = matches.get(key) ?? { count: 0, age }
      entry.count++
      matches.set(key, entry)
    }
  }
  const lookup = (dish) => matches.get(dish.restaurant_id + '/' + dish.id)
  return {
    requested: !!pattern,
    empty: !matches.size,
    query: pattern
      ? text
          .replace(pattern, ' ')
          .replace(
            /\b(?:please|show|me|give|suggest|order|add|my|again|i want|repeat|reorder)\b/g,
            ' ',
          )
          .replace(/\s+/g, ' ')
          .trim()
      : text,
    rank(dishes, promote) {
      // Retain the original ranking for ties and explicit price/speed searches.
      const result = pattern ? dishes.filter(lookup) : [...dishes]
      if (promote && matches.size)
        result.sort(
          (a, b) =>
            (lookup(b)?.count ?? 0) - (lookup(a)?.count ?? 0) ||
            (lookup(a)?.age ?? 10) - (lookup(b)?.age ?? 10),
        )
      return result.map((d) =>
        lookup(d) ? { ...d, recentOrders: lookup(d).count } : d,
      )
    },
  }
}
