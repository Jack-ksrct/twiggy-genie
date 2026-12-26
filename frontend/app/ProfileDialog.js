import { useState } from 'react'
import { X, Check } from 'lucide-react'
import { MealDialog } from './CheckoutDialogs'
import { money, cities, diets } from './agent.mjs'

export function Profile({ profile, close, save, busy, serverError, clearError }) {
  const [p, set] = useState(profile)
  const [incompatible, warn] = useState([])
  const [errors, setErrors] = useState({})
  const areas = deliveryAreas[p.city] || deliveryAreas.Bengaluru
  const selectedArea = areas.findIndex(([name]) => name === p.address)
  return (
    <MealDialog title="Meal preferences" close={close}>
      <form
        onChange={() => {
          warn([])
          setErrors({})
          clearError()
        }}
        onSubmit={(e) => {
          e.preventDefault()
          const next = { ...p, address: p.address.trim() }
          const errs = {}
          if (!next.address || next.address.length > 220)
            errs.address = 'Enter a delivery label between 1 and 220 characters.'
          if (
            !Number.isInteger(next.budget) ||
            next.budget < 1 ||
            next.budget > 100000
          )
            errs.budget = 'Choose a budget between ₹1 and ₹1,00,000.'
          setErrors(errs)
          if (Object.keys(errs).length) return
          save(
            next,
            incompatible.map((d) => d.id),
            warn,
          )
        }}
      >
        <div className="row">
          <h2>Meal preferences</h2>
          <button type="button" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        <label>
          Delivery city
          <select
            value={p.city}
            onChange={(e) =>
              set({
                ...p,
                city: e.target.value,
                address: 'City centre',
                lat: cities[e.target.value][0],
                lng: cities[e.target.value][1],
              })
            }
          >
            {Object.keys(cities).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Delivery area
          <select
            value={selectedArea < 0 ? 0 : selectedArea}
            onChange={(e) => {
              const [name, lat, lng] = areas[Number(e.target.value)]
              set({ ...p, address: name, lat, lng })
            }}
          >
            {areas.map(([name], i) => (
              <option value={i} key={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Delivery address
          <input
            required
            value={p.address || ''}
            maxLength={220}
            aria-invalid={!!errors.address}
            onChange={(e) => set({ ...p, address: e.target.value })}
          />
        </label>
        {errors.address && <small role="alert">{errors.address}</small>}
        <small>
          Delivery times use the selected area in {p.city}. Coordinates are
          validated against the city on the server.
        </small>
        <label>
          Diet
          <select
            value={p.diet}
            onChange={(e) => set({ ...p, diet: e.target.value })}
          >
            {Object.entries(diets).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {p.diet === 'nonveg' && (
          <small>
            Meat and seafood only. Choose All dishes to include vegetarian and
            egg dishes.
          </small>
        )}
        <label>
          Maximum bill (₹)
          <input
            required
            type="number"
            min="1"
            max="100000"
            step="1"
            aria-invalid={!!errors.budget}
            value={p.budget || ''}
            onChange={(e) =>
              set({
                ...p,
                budget:
                  e.target.value === '' ? '' : Number(e.target.value),
              })
            }
          />
        </label>
        {errors.budget && <small role="alert">{errors.budget}</small>}
        <div
          className="wrap budgetOptions"
          role="group"
          aria-label="Budget presets"
        >
          {[300, 500, 1000, 2000, 5000].map((budget) => (
            <button
              type="button"
              key={budget}
              aria-pressed={p.budget === budget}
              onClick={() => {
                warn([])
                set({ ...p, budget })
              }}
            >
              {money(budget * 100)}
            </button>
          ))}
        </div>
        <fieldset>
          <legend>Allergens to avoid</legend>
          <div className="wrap">
            {[
              'peanut',
              'tree_nut',
              'egg',
              'dairy',
              'soy',
              'gluten',
              'shellfish',
              'fish',
            ].map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={p.allergens.includes(a)}
                onClick={() => {
                  warn([])
                  set({
                    ...p,
                    allergens: p.allergens.includes(a)
                      ? p.allergens.filter((k) => k !== a)
                      : [...p.allergens, a],
                  })
                }}
              >
                {p.allergens.includes(a) && <Check size={14} />}
                {a.replace('_', ' ')}
              </button>
            ))}
          </div>
        </fieldset>
        <p className="note">
          Saving keeps your chat and compatible items. These settings replace
          your chat filters, including any time and spice limits. Menus may omit
          allergens; labels come from ingredient tags, not verified recipes.
        </p>
        {!!incompatible.length && (
          <p role="alert">
            These dishes no longer match your diet, exclusions or city and will
            be removed from your selections.{' '}
            {incompatible.map((d) => d.name).join(', ')}.
          </p>
        )}
        {serverError && <p role="alert">{serverError}</p>}
        <button disabled={busy} className="primary">
          {incompatible.length
            ? 'Remove listed dishes and save'
            : 'Save preferences'}
        </button>
      </form>
    </MealDialog>
  )
}

