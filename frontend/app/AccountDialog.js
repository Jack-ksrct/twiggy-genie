import { useState } from 'react'
import { X } from 'lucide-react'
import { MealDialog } from './CheckoutDialogs'
import { money } from './agent.mjs'
import { orderLabels, orderTime, orderRestaurants } from './chat-helpers'

export function Account({ email, close, history, call }) {
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  async function signOut() {
    setWaiting(true)
    try {
      await call('logout')
      window.location.replace('/')
    } catch (e) {
      setError(e.message)
      setWaiting(false)
    }
  }
  return (
    <MealDialog
      title="Account"
      close={() => {
        if (!waiting) close()
      }}
    >
      <div className="row">
        <h2>Your account</h2>
        <button
          type="button"
          aria-label="Close"
          disabled={waiting}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <p>{email}</p>
      <h3 className="recent">Recent orders</h3>
      {history.length ? (
        history.map((o) => (
          <div key={o.order_id} className="item">
            <strong>Order {o.order_id}</strong>
            <small>
              {orderTime(o.created)} · {orderLabels[o.status] || o.status} ·{' '}
              {money(o.receipt.total_paise)}
            </small>
            <small>{orderRestaurants(o.receipt)}</small>
            <small>
              {o.receipt.items.map((d) => d.quantity + ' × ' + d.name).join(', ')}
            </small>
          </div>
        ))
      ) : (
        <p>No orders yet.</p>
      )}

      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={waiting} onClick={signOut}>
        {waiting ? 'Signing out…' : 'Sign out'}
      </button>
    </MealDialog>
  )
}

