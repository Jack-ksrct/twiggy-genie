import { useState, useEffect, useRef } from 'react'
import { X, Clock3, MapPin } from 'lucide-react'
import { money, capLabel, deliveryGroups } from './agent.mjs'

export function MealDialog({ title, close, children, className }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (
          className === 'chatSidebar' &&
          e.target === ref.current &&
          e.clientX > ref.current.getBoundingClientRect().right
        )
          close()
      }}
    >
      {children}
    </dialog>
  )
}

export function BudgetDialog({ decision, close, approve, edit }) {
  const { hard, cap, maximum, subtotal, tax, delivery, total } = decision
  const title = hard
    ? 'Above your saved maximum'
    : 'Go over your search budget?'
  return (
    <MealDialog title={title} close={close}>
      <div className="budgetPrompt">
        <div className="row">
          <h2>{title}</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <p>
          {hard ? (
            <>
              Your saved maximum is <strong>{money(maximum)}</strong>. Try fewer
              servings or edit your meal preferences.
            </>
          ) : (
            <>
              You asked for meals <strong>{capLabel(cap)}</strong>. This change
              would bring your entire cart to <strong>{money(total)}</strong>.
            </>
          )}
        </p>
        <div className="bill">
          <div className="row">
            Food<span>{money(subtotal)}</span>
          </div>
          <div className="row">
            Tax<span>{money(tax)}</span>
          </div>
          <div className="row">
            Delivery<span>{money(delivery)}</span>
          </div>
          <div className="row total">
            New total<span>{money(total)}</span>
          </div>
        </div>
        {!hard && (
          <p className="note">
            Use your saved maximum of {money(maximum)} for this cart?
            Suggestions will stay {capLabel(cap)}. You’ll still review the bill
            before ordering.
          </p>
        )}
        {!hard && (
          <button className="primary" onClick={approve}>
            Use {money(maximum)} for this order
          </button>
        )}
        {hard && (
          <button className="primary" onClick={edit}>
            Edit preferences
          </button>
        )}
        <button className="backToCart" onClick={close}>
          {hard ? 'Back to cart' : 'Keep my current limit'}
        </button>
      </div>
    </MealDialog>
  )
}

export function QuoteActions({ quote, send, review }) {
  const remaining = () =>
    Math.max(0, Math.ceil(quote.expires - Date.now() / 1000))
  const [seconds, setSeconds] = useState(remaining)
  useEffect(() => {
    const interval = setInterval(() => setSeconds(remaining()), 1000)
    return () => clearInterval(interval)
  }, [quote.expires])
  if (!seconds)
    return (
      <div className="actions">
        <small>This bill expired.</small>
        <button className="primary" onClick={review}>
          Check the latest price
        </button>
      </div>
    )
  return (
    <div className="actions">
      <small aria-live="off">
        <Clock3 size={14} /> {Math.floor(seconds / 60)}:
        {String(seconds % 60).padStart(2, '0')} left
      </small>
      <button onClick={() => send('No')}>Go back</button>
      <button className="primary" onClick={() => send('Yes')}>
        {quote.extra ? 'Confirm again' : 'Yes, place order'} ·{' '}
        {money(quote.receipt.total_paise)}
      </button>
    </div>
  )
}

export function Bill({ cart, detail }) {
  if (!cart.items.length) return null
  return (
    <div className="bill">
      {detail && (
        <strong>
          <MapPin size={15} /> {cart.restaurant_name} · {cart.destination} ·{' '}
          {cart.city}
        </strong>
      )}
      {detail &&
        deliveryGroups(cart).map((group) => (
          <div key={group.restaurant_id}>
            {cart.deliveries && (
              <div className="deliveryName">
                <strong>{group.restaurant_name}</strong>
                <small>
                  {money(group.delivery_paise)} delivery · ~
                  {group.estimated_minutes} min
                </small>
              </div>
            )}
            {group.items.map((d) => (
              <div className="row" key={d.id}>
                {d.quantity} × {d.name}
                <span>{money(d.quantity * d.price * 100)}</span>
              </div>
            ))}
          </div>
        ))}
      {cart.items.length > 0 && (
        <>
          <div className="row">
            Items<span>{money(cart.subtotal_paise)}</span>
          </div>
          <div className="row">
            {cart.deliveries
              ? 'Delivery × ' + cart.deliveries.length
              : 'Delivery'}
            {cart.estimated_minutes != null &&
              ' · ~' + cart.estimated_minutes + ' min'}
            <span>{money(cart.delivery_paise)}</span>
          </div>
          <div className="row">
            Tax<span>{money(cart.tax_paise)}</span>
          </div>
        </>
      )}
      <div className="row total">
        Total<span>{money(cart.total_paise)}</span>
      </div>
    </div>
  )
}
