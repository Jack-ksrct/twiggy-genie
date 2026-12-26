import { Check, Clock3 } from 'lucide-react'
import { serviceHours } from './agent.mjs'
import { savedDishes } from './chat-history.mjs'

export function CartToast({ notice }) {
  return (
    <div
      key={notice.seq}
      className="cartToast"
      role="status"
      aria-atomic="true"
    >
      <Check size={19} aria-hidden="true" />
      <div>
        <strong>Added to cart</strong>
        <div className="addedLine">
          <span>{notice.name}</span> × {notice.quantity}
        </div>
      </div>
    </div>
  )
}

export function KitchenHours({ schedule, now }) {
  const hours = serviceHours(schedule, now)
  if (!hours) return null
  return (
    <small className={'kitchenHours ' + (hours.open ? 'isOpen' : 'isClosed')}>
      <span>
        <Clock3 size={13} aria-hidden="true" />
        {hours.open ? 'Open now' : 'Closed'}
      </span>
      {hours.label}
    </small>
  )
}

export function SavedDetails({ details, hours, now, busy, onCheck }) {
  const meals = savedDishes(details)
  if (!meals.length) return <div className="savedDetails">{details}</div>
  return (
    <div className="savedMenu">
      <small>Saved prices · We’ll check the menu before adding.</small>
      {meals.map(({ name, restaurant, servings, previousPrice }, index) => {
        const open = serviceHours(hours?.[restaurant], now)?.open
        return (
          <div className="dish savedDish" key={index}>
            <div>
              <strong>
                {servings > 1 ? servings + ' × ' : ''}
                {name}
              </strong>
              <small>
                {restaurant} · Previously {previousPrice}
              </small>
              <KitchenHours schedule={hours?.[restaurant]} now={now} />
            </div>
            <button
              type="button"
              disabled={busy}
              aria-label={
                (open ? 'Check and add ' : 'Check availability for ') +
                name +
                ' from ' +
                restaurant
              }
              onClick={() =>
                onCheck({
                  name,
                  restaurant,
                  servings,
                  previousPrice: open ? previousPrice : undefined,
                })
              }
            >
              {open ? 'Check & add' : 'Check availability'}
            </button>
          </div>
        )
      })}
    </div>
  )
}

export function DishDetails({ dish }) {
  return (
    <small>
      {dish.veg_type === 'veg'
        ? 'Veg'
        : dish.veg_type === 'egg'
          ? 'Egg'
          : 'Non-veg'}{' '}
      · Spice {dish.spice_level}/5 ·{' '}
      {dish.jain_friendly ? 'Jain-labelled' : 'Jain unverified'} ·{' '}
      {dish.allergens.length
        ? 'Listed allergens: ' +
          dish.allergens.map((a) => a.replace('_', ' ')).join(', ')
        : 'Allergen ingredients unknown (no tags listed)'}{' '}
      (ingredient tags only, not recipe-verified)
    </small>
  )
}
