import { money } from './agent.mjs'

// Store just the transcript and a readable price snapshot. No live controls,
// order authorizations, delivery addresses or tool arguments survive a reload.
export function transcriptEntry(message) {
  const { text, user, picks, previews, bill } = message
  const lines = (picks ?? previews ?? []).map((dish) => {
    const count = dish.servings > 1 ? dish.servings + ' × ' : ''
    return (
      count + dish.name + ' · ' + dish.r.name + ' · ' + money(dish.total_paise)
    )
  })
  if (bill) {
    for (const d of bill.items)
      lines.push(
        d.quantity + ' × ' + d.name + ' · ' + money(d.price * d.quantity * 100),
      )
    lines.push('Total including delivery and tax · ' + money(bill.total_paise))
  }
  return {
    id: crypto.randomUUID(),
    author: user ? 'user' : 'genie',
    text,
    details: lines.join('\n').slice(0, 4000),
  }
}

export function historicalMessages(page) {
  return page.messages.map(({ author, text, details }) => ({
    user: author === 'user',
    text,
    details,
    saved: true,
  }))
}

// Only a tab-local pointer is needed for refresh. The server verifies ownership.
const pointer = 'twiggy-open-chat'
export function rememberThread(tag, id) {
  try {
    if (id) sessionStorage.setItem(pointer, JSON.stringify({ tag, id }))
    else sessionStorage.removeItem(pointer)
  } catch {}
}

export function rememberedThread(tag) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(pointer))
    if (tag && saved?.tag === tag) return saved.id
  } catch {}
  return null
}
