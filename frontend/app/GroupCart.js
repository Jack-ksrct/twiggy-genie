'use client'

import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { money } from './agent.mjs'
import './group.css'

const messages = {
  GROUP_NOT_FOUND: 'This invitation has expired or the host closed it.',
  GROUP_CHANGED:
    'Someone else changed the list. Check the refreshed quantities and try again.',
  GROUP_EMPTY: 'Wait for a friend to add a dish first.',
  GROUP_FULL: 'The group is full. Remove a pick to make room.',
  HOST_CHANGED: 'Your cart changed. Update the shared list before importing.',
  CITY_MISMATCH:
    'Your city changed. Close this invitation and create a new one.',
  STALE_CART:
    'Your cart changed in another tab. Check the updated cart and try again.',
  BUDGET_EXCEEDED:
    'The combined bill would exceed the host’s budget. Try fewer servings or a cheaper dish.',
  RESTRICTED:
    'A dish conflicts with the host’s food preferences. Update the list and remove it.',
  UNAVAILABLE: 'A kitchen closed. Please remove its dishes.',
  QUANTITY_LIMIT: 'The group can have up to 99 servings of the same dish.',
  ETA_EXCEEDED: 'This dish exceeds the host’s delivery time limit.',
  INVALID_LINE: 'This pick is no longer on the list. Refresh and try again.',
  SESSION_CHANGED: 'Your sign-in changed. Please reload Twiggy.',
}
function describe(e) {
  return (
    messages[e.message] || 'Couldn’t update the list. Refresh and try again.'
  )
}

// Only one write at a time. A poll started before an edit must never replace
// its newer result, even if the network returns those responses out of order.
export function useGroup(load) {
  const [data, setData] = useState(undefined)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)
  const writing = useRef(false)
  const read = useRef(load)
  useEffect(() => {
    read.current = load
  })
  async function refresh(quiet = false) {
    if (writing.current) return
    const id = ++latest.current
    if (!quiet) setError('')
    try {
      const next = await read.current()
      if (id === latest.current) setData(next)
    } catch (e) {
      if (id !== latest.current) return
      if (e.message === 'GROUP_NOT_FOUND') setData(null)
      setError(describe(e))
    }
  }
  useEffect(() => {
    refresh()
    return () => {
      latest.current++
    }
  }, [])
  useEffect(() => {
    if (!data) return
    const interval = setInterval(() => {
      if (!document.hidden) refresh(true)
    }, 8000)
    return () => clearInterval(interval)
  }, [!!data])
  async function change(request, done = setData, stale) {
    if (writing.current) return
    writing.current = true
    latest.current++
    setBusy(true)
    setError('')
    let retry = false
    try {
      done(await request())
    } catch (e) {
      setError(describe(e))
      if (e.message === 'STALE_CART') stale?.()
      if (e.message === 'GROUP_NOT_FOUND') setData(null)
      else retry = true
    } finally {
      writing.current = false
      setBusy(false)
      if (retry) refresh(true)
    }
  }
  return { data, error, busy, change, refresh }
}

export function Servings({ dish, count, edit, busy, available = true }) {
  return (
    <div className="groupCount">
      <button
        type="button"
        disabled={busy}
        aria-label={'Decrease ' + dish.name}
        onClick={() => edit(dish, count - 1)}
      >
        {count === 1 ? <Trash2 size={16} /> : <Minus size={16} />}
      </button>
      <strong>{count}</strong>
      <button
        type="button"
        disabled={!available || count >= 99 || busy}
        aria-label={'Increase ' + dish.name}
        onClick={() => edit(dish, count + 1)}
      >
        <Plus size={16} />
      </button>
    </div>
  )
}

export default function GroupCart({ data, edit, remove, busy }) {
  return (
    <div className="groupList">
      {!data.items.length && (
        <p>No picks yet. Your shared list updates automatically.</p>
      )}
      {data.items.map((line) => (
        <div key={line.id || line.dish_id} className="groupLine">
          <div>
            <span className="groupBy">{line.mine ? 'You' : line.guest}</span>
            <strong>
              {line.quantity} × {line.name}
            </strong>
            <span>{line.restaurant_name}</span>
            {!line.available && (
              <span className="groupWarning">
                Unavailable · remove before checkout
              </span>
            )}
          </div>
          <div>
            <strong>{money(line.price * line.quantity * 100)}</strong>
            {line.mine && edit && (
              <Servings
                dish={line}
                count={line.quantity}
                available={line.available}
                edit={edit}
                busy={busy}
              />
            )}
            {remove && line.id && (
              <button
                className="groupText"
                disabled={busy}
                onClick={() => remove(line.id)}
                aria-label={'Remove ' + line.guest + '’s ' + line.name}
              >
                <Trash2 size={14} />
                Remove
              </button>
            )}
          </div>
        </div>
      ))}
      <div className="groupTotal">
        <span>Items</span>
        <span>{money(data.subtotal_paise)}</span>
        <span>Delivery</span>
        <span>{money(data.delivery_paise)}</span>
        <span>Tax</span>
        <span>{money(data.tax_paise)}</span>
        <strong>Group total</strong>
        <strong>{money(data.total_paise)}</strong>
      </div>
    </div>
  )
}
