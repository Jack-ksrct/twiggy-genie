'use client'

import { useState } from 'react'
import { RefreshCw, ShoppingBag, Plus, Clock3 } from 'lucide-react'
import Genie from '../../Genie'
import GroupCart, { useGroup, Servings } from '../../GroupCart'
import { api, money, serviceHours } from '../../agent.mjs'

export default function GroupOrder({ code }) {
  const [name, setName] = useState(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)
  const browse = (restaurant_id) =>
    api('', 'groupBrowse', { code, restaurant_id })
  const { data, error, refresh, change, busy } = useGroup(() =>
    browse(selected),
  )
  const restaurant = data?.restaurants.find((r) => r.id === data.restaurant_id)
  const hours = restaurant && serviceHours(restaurant.open_hours, Date.now())
  const mine = data?.items.filter((line) => line.mine) || []
  const displayName = name ?? mine[0]?.guest ?? ''
  function select(id) {
    change(() =>
      browse(id).then((result) => {
        setSelected(result.restaurant_id)
        setQuery('')
        return result
      }),
    )
  }
  function edit(dish, quantity) {
    const restaurant_id = dish.restaurant_id
    change(() =>
      api('', 'groupEdit', {
        code,
        restaurant_id,
        revision: data.revision,
        dish_id: dish.dish_id || dish.id,
        quantity,
        name: displayName.trim() || 'Guest',
      }).then((result) => {
        if (restaurant_id !== data.restaurant_id) setQuery('')
        setSelected(result.restaurant_id)
        return result
      }),
    )
  }
  const dishes =
    data?.menu.filter((d) =>
      d.name.toLowerCase().includes(query.trim().toLowerCase()),
    ) || []
  return (
    <div className="groupPage" role="main">
      <div className="groupRow groupHeader">
        <a href="/" rel="noreferrer">
          <Genie size={46} /> Twiggy <em>Genie</em>
        </a>
        {data && (
          <a className="groupJump" href="#shared">
            <ShoppingBag size={16} />
            {money(data.total_paise)}
          </a>
        )}
      </div>
      {error && (
        <div role="alert" className="groupWarning">
          {error}{' '}
          <button
            className="groupText"
            disabled={busy}
            onClick={() => refresh()}
          >
            Refresh
          </button>
        </div>
      )}
      {!data ? (
        <div className="groupCard">
          <h1>
            {data === null
              ? 'Invitation closed'
              : error
                ? 'Couldn’t load invitation'
                : 'Opening your invitation…'}
          </h1>
          {data === null && (
            <p>Ask the host for a new link to start another group order.</p>
          )}
        </div>
      ) : (
        <>
          <div className="groupIntro">
            <span className="groupMeta">{data.city} · Group order</span>
            <h1>What would you like?</h1>
            <p>
              Choose your dishes. Everyone with the link can see the picks. The
              host reviews the total and places one simulated order.
            </p>
          </div>
          <div className="groupGrid">
            <div className="groupCard">
              <div className="groupFields">
                <label>
                  Display name
                  <input
                    maxLength={32}
                    autoComplete="off"
                    placeholder="Guest"
                    value={displayName}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                {restaurant && (
                  <label>
                    Restaurant
                    <select
                      value={restaurant.id}
                      disabled={busy}
                      onChange={(e) => select(e.target.value)}
                    >
                      {data.restaurants.map((r) => (
                        <option value={r.id} key={r.id}>
                          {r.name} · {r.cuisine}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {restaurant ? (
                <>
                  {hours && (
                    <div className="groupHours">
                      <Clock3 size={15} /> {hours.label}
                    </div>
                  )}
                  <input
                    className="groupSearch"
                    type="search"
                    placeholder="Search this menu"
                    aria-label="Search this menu"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {!dishes.length && (
                    <p>No matches here. Try another name or restaurant.</p>
                  )}
                  {dishes.map((d) => {
                    const count = mine.find(
                      (line) => line.dish_id === d.id,
                    )?.quantity
                    return (
                      <div className="groupLine" key={d.id}>
                        <div>
                          <strong>{d.name}</strong>
                          <span>
                            ★ {d.rating} · {d.prep_minutes} min prep
                          </span>
                          <span>
                            {
                              { veg: 'Veg', nonveg: 'Non-veg', egg: 'Egg' }[
                                d.veg_type
                              ]
                            }{' '}
                            · Spice {d.spice_level}/5
                          </span>
                          <span>
                            {d.allergens.length
                              ? 'Contains ' +
                                d.allergens.join(', ').replaceAll('_', ' ')
                              : 'No listed allergens'}
                          </span>
                        </div>
                        <div>
                          <strong>{money(d.price * 100)}</strong>
                          {count ? (
                            <Servings
                              dish={d}
                              count={count}
                              edit={edit}
                              busy={busy}
                            />
                          ) : (
                            <button
                              className="groupAdd"
                              disabled={busy}
                              aria-label={'Add ' + d.name}
                              onClick={() => edit(d, 1)}
                            >
                              <Plus size={16} /> Add
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </>
              ) : (
                <p>
                  No kitchens are open for these preferences right now. Ask the
                  host to check their limits or try later.
                </p>
              )}
            </div>
            <div className="groupCard groupBill" id="shared">
              <div className="groupRow">
                <h2>Shared picks</h2>
                <button
                  className="groupText"
                  disabled={busy}
                  onClick={() => refresh()}
                >
                  <RefreshCw size={15} />
                  Refresh
                </button>
              </div>
              <p role="status">
                {mine.length
                  ? 'Your picks are saved. You can adjust them here.'
                  : 'You can edit only your own servings on this browser.'}
              </p>
              <GroupCart data={data} edit={edit} busy={busy} />
              <p>
                Includes one delivery fee per restaurant. Your host checks
                availability and prices again before confirming.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
