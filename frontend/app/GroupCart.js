'use client'

import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { money } from './agent.mjs'
import './group.css'

const messages = {
  GROUP_IMPORTED: 'The host already imported this group order into their cart.',
  GROUP_CLOSED: 'The host closed this group order.',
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
  INVALID_NAME:
    'Please use a display name without invisible direction-control characters.',
  SESSION_CHANGED: 'Your sign-in changed. Please reload Twiggy.',
}
function describe(e) {
  return (
    messages[e.message] || 'Couldn’t update the list. Refresh and try again.'
  )
}

// Writes are serialized so a quick Remove followed by + Add executes in order
// instead of dropping the second tap. Reads carry a sequence number so a slow
// poll can never overwrite a newer write result.
const terminalReason = (message) =>
  message === 'GROUP_IMPORTED'
    ? 'imported'
    : message === 'GROUP_CLOSED'
      ? 'closed'
      : message === 'GROUP_NOT_FOUND'
        ? 'expired'
        : null

export function useGroup(load, formatError) {
  const [data, setData] = useState(undefined)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState(null)
  const [busy, setBusy] = useState(false)
  const [pendingKey, setPendingKey] = useState(null)
  const [closed, setClosed] = useState(null)
  const latest = useRef(0)
  const active = useRef(0)
  const dataRef = useRef(undefined)
  const errorRef = useRef('')
  const format = useRef(formatError)
  const read = useRef(load)
  useEffect(() => {
    read.current = load
    format.current = formatError
  })
  const apply = (next) => {
    dataRef.current = next
    setData(next)
  }
  const fail = (e) => {
    const message = format.current
      ? format.current(e, dataRef.current)
      : describe(e)
    errorRef.current = message
    setError(message)
    setDetail(e.details || null)
  }
  const clearError = () => {
    errorRef.current = ''
    setError('')
    setDetail(null)
  }
  const markClosed = (reason) => {
    apply(null)
    setClosed(reason)
    clearError()
  }
  async function refresh(quiet = false) {
    // A read never runs across a write: the write result is the newer state.
    if (quiet && active.current) return null
    const id = ++latest.current
    if (!quiet) clearError()
    try {
      const next = await read.current()
      if (id !== latest.current || active.current) return next
      // A successful refresh reconciles the shared state, including stale
      // budget messages once someone removes a pick or the limit changes.
      if (
        quiet &&
        errorRef.current &&
        JSON.stringify(next) !== JSON.stringify(dataRef.current)
      )
        clearError()
      setClosed(null)
      apply(next)
      return next
    } catch (e) {
      if (id !== latest.current) return null
      const reason = terminalReason(e.message)
      if (reason) return markClosed(reason)
      fail(e)
      return null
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
  function change(request, done = apply, stale, key = null) {
    latest.current++
    active.current++
    setBusy(true)
    setPendingKey(key)
    clearError()
    const task = async () => {
      let reconcile = false
      try {
        const result = await request()
        done(result)
        // Any read that started before this write must not overwrite it.
        latest.current++
        return result
      } catch (e) {
        if (e.message === 'STALE_CART') stale?.()
        const reason = terminalReason(e.message)
        if (reason) markClosed(reason)
        else {
          fail(e)
          reconcile = true
        }
        return null
      } finally {
        active.current--
        if (!active.current) {
          setBusy(false)
          setPendingKey(null)
          if (reconcile) refresh(true)
        } else if (pendingKey === key) setPendingKey(null)
      }
    }
    // Chain every write behind the previous one, even if another is in flight.
    const next = Promise.resolve().then(task)
    queue.current = queue.current.then(() => next, () => next)
    return next
  }
  const queue = useRef(Promise.resolve())
  // Queued writes run after earlier ones, so they must read the live revision
  // at execution time instead of the revision captured when the tap happened.
  const revision = () => dataRef.current?.revision ?? 0
  return {
    data,
    error,
    detail,
    busy,
    pendingKey,
    closed,
    revision,
    change,
    refresh,
  }
}

export function Servings({ dish, count, edit, busy, available = true, pending = false }) {
  return (
    <div className="groupCount">
      <button
        type="button"
        disabled={busy || pending}
        aria-label={'Decrease ' + dish.name}
        onClick={() => edit(dish, count - 1)}
      >
        {count === 1 ? <Trash2 size={16} /> : <Minus size={16} />}
      </button>
      <strong>{count}</strong>
      <button
        type="button"
        disabled={!available || count >= 99 || busy || pending}
        aria-label={'Increase ' + dish.name}
        onClick={() => edit(dish, count + 1)}
      >
        <Plus size={16} />
      </button>
    </div>
  )
}

export default function GroupCart({
  data,
  edit,
  remove,
  busy,
  pendingKey = null,
}) {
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
                pending={pendingKey === 'dish:' + (line.dish_id || line.id)}
              />
            )}
            {remove && line.id && (
              <button
                className="groupText"
                disabled={busy || pendingKey === 'line:' + line.id}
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
        {data.budget_paise != null && (
          <>
            <span>Host’s budget</span>
            <span>{money(data.budget_paise)}</span>
          </>
        )}
        {data.limit_paise != null &&
          data.limit_paise !== data.budget_paise && (
            <>
              <span>Current limit ({data.limit_source})</span>
              <span>{money(data.limit_paise)}</span>
            </>
          )}
        {data.limit_paise != null && (
          <>
            <span>Remaining</span>
            <span className={data.over_budget ? 'groupWarning' : undefined}>
              {data.over_budget
                ? 'Over by ' + money(data.total_paise - data.limit_paise)
                : money(data.limit_paise - data.total_paise)}
            </span>
          </>
        )}
        <small className="groupIncludes">
          Total includes delivery and tax.
        </small>
      </div>
    </div>
  )
}
