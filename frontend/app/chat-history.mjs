import { money } from './agent.mjs'

// Older transcripts only contain display text. Use the two names and count
// strictly as search terms. Never turn a saved price or receipt into a cart line.
export function savedDishes(details) {
  if (!details) return []
  const rows = details.split('\n')
  if (rows.length > 4) return []
  const result = []
  for (const row of rows) {
    const match = row.match(
      /^(?:([1-9]\d?) × )?([^·\n]{1,120}) · ([^·\n]{1,120}) · (₹\d[\d,]*(?:\.\d{2})?)$/,
    )
    if (!match) return []
    const [, count, name, restaurant, previousPrice] = match
    result.push({
      name,
      restaurant,
      servings: Number(count || 1),
      previousPrice,
    })
  }
  return result
}

// Store just the transcript and a readable price snapshot. No live controls,
// order authorizations, delivery addresses or tool arguments survive a reload.
function summary({ picks, previews, bill }) {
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
  return lines.join('\n').slice(0, 4000)
}

// Keep the menu visible as a snapshot when a newer search retires its buttons.
export function retireMenu(message) {
  if (!message.picks && !message.previews) return message
  const hours = Object.fromEntries(
    (message.picks ?? message.previews)
      .filter((d) => d.r.open_hours)
      .map((d) => [d.r.name, d.r.open_hours]),
  )
  return {
    text: message.text,
    details: summary(message),
    stale: true,
    ...(Object.keys(hours).length ? { hours } : {}),
  }
}

export function transcriptEntry(message) {
  return {
    id: crypto.randomUUID(),
    author: message.user ? 'user' : 'genie',
    text: message.text,
    details: summary(message),
  }
}

export function historicalMessages(page) {
  return page.messages.map(({ author, text, details }) => ({
    user: author === 'user',
    text,
    details,
    saved: true,
    ...(page.hours ? { hours: page.hours } : {}),
  }))
}

// Only a tab-local pointer is needed for refresh. The server verifies ownership.
const pointer = 'twiggy-open-chat'
export function rememberThread(tag, id) {
  try {
    // A deliberate New chat stays blank on refresh, even with older history.
    sessionStorage.setItem(pointer, JSON.stringify({ tag, id }))
  } catch {}
}

export function rememberedThread(tag) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(pointer))
    if (tag && saved?.tag === tag) return saved.id
  } catch {}
}

export async function resumeThread(tag, request, id = rememberedThread(tag)) {
  if (id === undefined) {
    const { threads } = await request(tag, 'listChats', {})
    id = threads[0]?.id
  }
  if (!id) return {}
  return { id, page: await request(tag, 'readChat', { id }) }
}
