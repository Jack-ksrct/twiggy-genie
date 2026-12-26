'use client'

import { useState } from 'react'
import { RefreshCw, ShoppingBag, Plus, Clock3, Check } from 'lucide-react'
import Genie from '../../Genie'
import GroupCart, { useGroup, Servings } from '../../GroupCart'
import { api, money, serviceHours } from '../../agent.mjs'

const validationError = (value) => {
  const name = (value || '').trim()
  if (/\p{Cf}/u.test(name)) return 'INVALID_NAME'
  return ''
}

export default function GroupOrder({ code }) {
  const [draftName, setDraftName] = useState(null)
  const [savedName, setSavedName] = useState(null)
  const [nameNotice, setNameNotice] = useState('')
  const [nameError, setNameError] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)
  const browse = (restaurant_id) =>
    api('', 'groupBrowse', { code, restaurant_id })
  const {
    data,
    error,
    detail,
    busy,
    closed,
    refresh,
    change,
    revision,
    pendingKey,
  } = useGroup(() => browse(selected))
  const restaurant = data?.restaurants.find((r) => r.id === data.restaurant_id)
  const hours = restaurant && serviceHours(restaurant.open_hours, Date.now())
  const mine = data?.items.filter((line) => line.mine) || []
  const displayName = savedName ?? data?.name ?? mine[0]?.guest ?? ''
  const nameInput = draftName ?? displayName
  function select(id) {
    change(() => browse(id), undefined, undefined, 'browse').then((result) => {
      if (!result) return
      setSelected(result.restaurant_id)
      setQuery('')
    })
  }
  function edit(dish, quantity) {
    const restaurant_id = dish.restaurant_id
    // Read the revision when this queued write actually runs, so a quick
    // Remove followed by + Add cannot be rejected with a stale revision.
    change(
      () =>
        api('', 'groupEdit', {
          code,
          restaurant_id,
          revision: revision(),
          dish_id: dish.dish_id || dish.id,
          quantity,
          name: displayName.trim() || 'Guest',
        }).then((result) => {
          if (restaurant_id !== data.restaurant_id) setQuery('')
          setSelected(result.restaurant_id)
          return result
        }),
      undefined,
      undefined,
      'dish:' + (dish.dish_id || dish.id),
    )
  }
  async function saveName() {
    const value = (draftName ?? displayName).trim()
    const invalid = validationError(value)
    if (invalid) {
      setNameError(
        'Please use a display name without invisible direction-control characters.',
      )
      setNameNotice('')
      return
    }
    setNameError('')
    setNameNotice('')
    setSavingName(true)
    try {
      const result = await change(
        () => api('', 'groupName', { code, name: value || 'Guest' }),
        undefined,
        undefined,
        'name',
      )
      if (!result) return
      setSavedName(
        result.name ||
          result.items.find((line) => line.mine)?.guest ||
          value ||
          'Guest',
      )
      setDraftName(null)
      setNameNotice('Name saved')
    } finally {
      setSavingName(false)
    }
  }
  const dishes =
    data?.menu.filter((d) =>
      d.name.toLowerCase().includes(query.trim().toLowerCase()),
    ) || []
  const budget = detail?.error === 'BUDGET_EXCEEDED' ? detail : null
  const closedCopy =
    closed === 'imported'
      ? {
          title: 'Picks already imported',
          body: 'The host imported this group order into their cart. This link is now closed and can’t take more picks.',
        }
      : closed === 'closed'
        ? {
            title: 'Invitation closed',
            body: 'The host closed this group order. Ask the host for a new link to start another group order.',
          }
        : {
            title: 'Invitation expired or closed',
            body: 'Ask the host for a new link to start another group order.',
          }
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
      {nameError && (
        <div role="alert" className="groupWarning">
          {nameError}
        </div>
      )}
      {error && !closed && !budget && (
        <div role="alert" className="groupWarning">
          {error}{' '}
          <button
            disabled={busy}
            className="groupText"
            onClick={() => refresh()}
          >
            Refresh
          </button>
        </div>
      )}
      {budget && (
        <div role="alert" className="groupBudgetAlert">
          <strong>Over the host’s limit</strong>
          <p>
            That addition would cost {money(budget.cost_paise)} more
            {budget.remaining_paise != null &&
              ` with ${money(budget.remaining_paise)} remaining`}
            . Nothing was added.
          </p>
          {budget.alternatives?.length > 0 && (
            <>
              <p>Affordable picks that fit right now:</p>
              <div className="groupAlternatives">
                {budget.alternatives.map((option) => (
                  <button
                    key={option.dish_id}
                    type="button"
                    className="groupAdd"
                    onClick={() =>
                      edit(
                        {
                          id: option.dish_id,
                          dish_id: option.dish_id,
                          restaurant_id: option.restaurant_id,
                        },
                        1,
                      )
                    }
                  >
                    <Plus size={14} /> {option.name} · {money(option.cost_paise)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {!data ? (
        <div className="groupCard groupClosed">
          <h1>
            {closed
              ? closedCopy.title
              : error
                ? 'Couldn’t load invitation'
                : 'Opening your invitation…'}
          </h1>
          {closed ? (
            <p>{closedCopy.body}</p>
          ) : error ? (
            <p>Check your connection and try Refresh.</p>
          ) : null}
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
                    value={nameInput}
                    onChange={(e) => {
                      setDraftName(e.target.value)
                      setNameNotice('')
                      setNameError('')
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="groupPrimary"
                  disabled={savingName}
                  aria-busy={savingName}
                  onClick={saveName}
                >
                  {nameNotice && !savingName ? <Check size={15} /> : null}{' '}
                  {savingName ? 'Saving…' : 'Save name'}
                </button>
                {(savingName || nameNotice) && (
                  <span className="groupMeta" role="status">
                    {savingName ? 'Saving name…' : nameNotice}
                  </span>
                )}
                {restaurant && (
                  <label>
                    Restaurant
                    <select
                      value={restaurant.id}
                      aria-busy={pendingKey === 'browse'}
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
                              ? 'Listed allergens: ' +
                                d.allergens.join(', ').replaceAll('_', ' ')
                              : 'Allergen ingredients unknown (no tags listed)'}
                          </span>
                        </div>
                        <div>
                          <strong>{money(d.price * 100)}</strong>
                          {count ? (
                            <Servings
                              dish={d}
                              count={count}
                              edit={edit}
                              pending={pendingKey === 'dish:' + d.id}
                            />
                          ) : (
                            <button
                              className="groupAdd"
                              disabled={pendingKey === 'dish:' + d.id}
                              aria-busy={pendingKey === 'dish:' + d.id}
                              aria-label={'Add ' + d.name}
                              onClick={() => edit(d, 1)}
                            >
                              <Plus size={16} />{' '}
                              {pendingKey === 'dish:' + d.id
                                ? 'Adding…'
                                : 'Add'}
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
              {data.host_changed && (
                <div className="groupWarning" role="status">
                  The host changed their cart or preferences. Ask the host to
                  update the shared list before importing.
                </div>
              )}
              {data.limit_paise != null && (
                <div className="groupBudget" role="status">
                  <span>
                    {data.budget_paise != null
                      ? 'Host’s budget ' + money(data.budget_paise)
                      : 'Current limit ' + money(data.limit_paise)}
                  </span>
                  <span>Current total {money(data.total_paise)}</span>
                  <span className={data.over_budget ? 'groupWarning' : undefined}>
                    {data.over_budget
                      ? 'Over by ' + money(data.total_paise - data.limit_paise)
                      : money(data.limit_paise - data.total_paise) + ' remaining'}
                  </span>
                  <small>Includes delivery and tax</small>
                </div>
              )}
              <p role="status">
                {mine.length
                  ? 'Your picks are saved. You can adjust them here.'
                  : 'You can edit only your own servings on this browser.'}
              </p>
              <GroupCart
                data={data}
                edit={edit}
                busy={busy}
                pendingKey={pendingKey}
              />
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
