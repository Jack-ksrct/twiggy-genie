'use client'
import { useState, useEffect, useRef } from 'react'
import {
  MapPin,
  ChevronDown,
  ArrowUp,
  ArrowUpRight,
  ShoppingBag,
  Plus,
  Minus,
  Flame,
  Timer,
  Star,
  IndianRupee,
  SlidersHorizontal,
  X,
  Leaf,
  PanelLeft,
  Clock3,
  Check,
  LoaderCircle,
  Trash2,
  ShieldCheck,
} from 'lucide-react'
import Genie, { Tiffin } from './Genie'
import ChatSidebar from './ChatSidebar'
import { normalizeRequest } from './language.mjs'
import {
  historicalMessages,
  rememberThread,
  resumeThread,
  retireMenu,
  savedDishes,
  transcriptEntry,
} from './chat-history.mjs'
import {
  cities,
  defaults,
  exclusionClarification,
  diets,
  mealPreferences,
  serviceHours,
  budgetDecision,
  withQuantity,
  capLabel,
  money,
  line,
  api,
  openSession,
  rank,
  matches,
  latestPick,
  orderStatus,
} from './agent.mjs'

const prompts = [
  [Flame, 'Something spicy', 'Spicy food under ₹300', 'orange'],
  [Timer, 'In a hurry?', 'Food within 30 minutes', 'green'],
  [IndianRupee, 'Pocket-friendly', 'Meals under ₹200', 'blue'],
  [Star, 'Local favourites', 'Show me top rated dishes', 'gold'],
]
const empty = { items: [], total_paise: 0 }
const orderLabels = {
  PLACED: 'Order placed',
  ACCEPTED: 'Accepted by the kitchen',
  PREPARING: 'In the kitchen',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
}

function KitchenHours({ schedule, now }) {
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

function SavedDetails({ details, hours, now, busy, onCheck }) {
  const meals = savedDishes(details)
  if (!meals.length) return <div className="savedDetails">{details}</div>
  return (
    <div className="savedMenu">
      <small>
        Saved prices · Check availability to see today’s price and add a dish.
      </small>
      {meals.map(({ name, restaurant, servings, previousPrice }, index) => (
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
              'Check availability for ' + name + ' from ' + restaurant
            }
            onClick={() => onCheck({ name, restaurant, servings })}
          >
            Check availability
          </button>
        </div>
      ))}
    </div>
  )
}

function DishDetails({ dish }) {
  return (
    <small>
      {dish.veg_type === 'veg'
        ? 'Veg'
        : dish.veg_type === 'egg'
          ? 'Egg'
          : 'Non-veg'}{' '}
      · Spice {dish.spice_level}/5 ·{' '}
      {dish.allergens.length
        ? dish.allergens.map((a) => a.replace('_', ' ')).join(', ')
        : 'No listed allergens'}
    </small>
  )
}

function MealDialog({ title, close, children, className }) {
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

function BudgetDialog({ decision, close, approve }) {
  const { hard, cap, maximum, subtotal, tax, delivery, total, restaurant } =
    decision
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
              would bring your order from <strong>{restaurant}</strong> to{' '}
              <strong>{money(total)}</strong>.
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
            Use your saved maximum of {money(maximum)} for this restaurant’s
            order? Suggestions will stay {capLabel(cap)}. You’ll still review
            the bill before ordering.
          </p>
        )}
        {!hard && (
          <button className="primary" onClick={approve}>
            Use {money(maximum)} for this order
          </button>
        )}
        <button className={hard ? 'primary' : 'backToCart'} onClick={close}>
          {hard ? 'Back to cart' : 'Keep my current limit'}
        </button>
      </div>
    </MealDialog>
  )
}

function QuoteActions({ quote, send, review }) {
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

function Account({ email, close, done, history, call }) {
  const [signup, setSignup] = useState(false),
    [error, setError] = useState(''),
    [waiting, setWaiting] = useState(false)
  async function submit(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setWaiting(true)
    setError('')
    try {
      if (email) {
        await call('logout')
        window.location.reload()
        return
      } else {
        const args = {
          email: form.get('email'),
          password: form.get('password'),
        }
        if (signup)
          args.profile = {
            ...defaults,
            address: form.get('address'),
            city: form.get('city'),
          }
        args.keepGuestChats = form.has('keepGuestChats')
        await done(
          await call(signup ? 'signup' : 'login', args),
          args.keepGuestChats,
        )
      }
    } catch (e) {
      setError(e.message)
    } finally {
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
      <form onSubmit={submit}>
        <div className="row">
          <h2>
            {email ? 'Your account' : signup ? 'Create account' : 'Sign in'}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={waiting}
            onClick={close}
          >
            <X />
          </button>
        </div>
        {email ? (
          <>
            <p>{email}</p>
            <h3 className="recent">Recent orders</h3>
            {history.length ? (
              history.map((o) => (
                <div key={o.order_id} className="item">
                  {o.receipt.items
                    .map((d) => d.quantity + ' × ' + d.name)
                    .join(', ')}
                  <small>
                    {orderLabels[o.status]} · {money(o.receipt.total_paise)}
                  </small>
                </div>
              ))
            ) : (
              <p>No orders yet.</p>
            )}
          </>
        ) : (
          <>
            <small>
              Signed-in chats stay in your history until you delete them.
            </small>
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={10}
                maxLength={256}
                required
                placeholder="At least 10 characters"
              />
            </label>
            {signup && (
              <>
                <label>
                  City
                  <select name="city">
                    {Object.keys(cities).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Delivery address
                  <input name="address" required maxLength={220} />
                </label>
                <small>
                  We’ll start with vegetarian meals up to ₹500. You can change
                  both in Meal preferences.
                </small>
              </>
            )}
            <label className="keepGuest">
              <input type="checkbox" name="keepGuestChats" disabled={waiting} />
              Keep this session’s guest chats in my account
            </label>
            <small>
              Unchecked guest chats won’t be available after sign-in. Your guest
              cart stays separate.
            </small>
            <button
              className="link"
              type="button"
              disabled={waiting}
              onClick={() => {
                setSignup(!signup)
                setError('')
              }}
            >
              {signup ? 'Already registered? Sign in' : 'Create an account'}
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={waiting}>
          {email ? 'Sign out' : signup ? 'Sign up' : 'Sign in'}
        </button>
      </form>
    </MealDialog>
  )
}

function Profile({ profile, close, save, busy }) {
  const [p, set] = useState(profile)
  const [incompatible, warn] = useState([])
  return (
    <MealDialog title="Meal preferences" close={close}>
      <form
        onChange={() => warn([])}
        onSubmit={(e) => {
          e.preventDefault()
          save(
            p,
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
          Delivery address
          <input
            required
            value={p.address || ''}
            maxLength={220}
            onChange={(e) => set({ ...p, address: e.target.value })}
          />
        </label>
        <small>
          Delivery times use the coordinates below. They start at the city
          centre.
        </small>
        <div className="coords">
          {['lat', 'lng'].map((k) => (
            <label key={k}>
              {k === 'lat' ? 'Latitude' : 'Longitude'}
              <input
                type="number"
                step="any"
                min={k === 'lat' ? -90 : -180}
                max={k === 'lat' ? 90 : 180}
                required
                value={p[k] ?? ''}
                onChange={(e) =>
                  set({
                    ...p,
                    [k]: e.target.value === '' ? '' : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
        </div>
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
            value={p.budget || ''}
            onChange={(e) => set({ ...p, budget: Number(e.target.value) })}
          />
        </label>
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
          allergens.
        </p>
        {!!incompatible.length && (
          <p role="alert">
            These dishes no longer match your diet, exclusions or city and will
            be removed from your selections.{' '}
            {incompatible.map((d) => d.name).join(', ')}.
          </p>
        )}
        <button disabled={busy} className="primary">
          {incompatible.length
            ? 'Remove listed dishes and save'
            : 'Save preferences'}
        </button>
      </form>
    </MealDialog>
  )
}

export default function Page() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let timer
    const update = () => {
      clearTimeout(timer)
      const stamp = Date.now()
      setNow(stamp)
      timer = setTimeout(update, 60000 - (stamp % 60000))
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  const [profile, setProfile] = useState(defaults),
    [sessionTag, setSessionTag] = useState(''),
    [drafts, setDrafts] = useState([]),
    [pendingDish, setPendingDish] = useState(null),
    [decision, setDecision] = useState(null),
    [cart, setCart] = useState(empty)
  const [messages, setMessages] = useState([]),
    [input, setInput] = useState(''),
    [busy, setBusy] = useState(false)
  const [modal, setModal] = useState(false),
    [drawer, setDrawer] = useState(false),
    [quote, setQuote] = useState(null)
  const [orders, setOrders] = useState([]),
    [trace, setTrace] = useState(''),
    [filters, setFilters] = useState({})
  const [email, setEmail] = useState(null),
    [account, setAccount] = useState(false),
    [history, setHistory] = useState([])
  const [sidebar, setSidebar] = useState(false)
  const [before, setBefore] = useState(null)
  const [historyError, setHistoryError] = useState('')
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const thread = useRef(null)
  const oldHeight = useRef(null)
  const pendingOpen = useRef(null)
  const scroll = useRef(),
    latestMenu = useRef(),
    init = useRef(false),
    lock = useRef(false)
  function say(text, extra = {}) {
    setMessages((m) => [...m, { text, ...extra }])
    if (!sessionTag) return
    thread.current ??= { id: crypto.randomUUID(), create: true, queue: [] }
    thread.current.queue.push(transcriptEntry({ text, ...extra }))
  }
  const call = (name, args) => api(sessionTag, name, args)
  async function saveChat() {
    const chat = thread.current
    if (!chat?.queue.length) return
    try {
      while (chat.queue.length) {
        const messages = chat.queue.slice(0, 2)
        await call('appendChat', { id: chat.id, create: chat.create, messages })
        if (thread.current !== chat) return
        chat.queue.splice(0, messages.length)
        chat.create = false
        rememberThread(sessionTag, chat.id)
      }
      setHistoryError('')
    } catch (e) {
      if (thread.current !== chat) return
      if (e.message === 'CHAT_NOT_FOUND' && !chat.create) {
        // Keep only the new turn. Never recreate a transcript deleted elsewhere.
        const unsaved = chat.queue.length
        setMessages((list) => list.slice(-unsaved))
        thread.current = {
          id: crypto.randomUUID(),
          create: true,
          queue: chat.queue,
        }
        setBefore(null)
        await saveChat()
        if (!thread.current?.queue.length)
          setHistoryError(
            'This chat was deleted elsewhere. Your new messages are in a new chat.',
          )
      } else {
        setHistoryError('Some messages haven’t been saved yet.')
      }
    }
  }
  function selectThread(tag, id, page, remember = true) {
    thread.current = id ? { id, create: false, queue: [] } : null
    if (remember) rememberThread(tag, id)
    setBefore(page?.before ?? null)
    setMessages(page ? historicalMessages(page) : [])
    setHistoryError('')
    setQuote(null)
    setInput('')
  }
  function canLeaveChat() {
    return (
      !thread.current?.queue.length ||
      window.confirm('Some messages couldn’t be saved. Leave this chat anyway?')
    )
  }
  async function openChat(id) {
    if (thread.current?.id === id) return setSidebar(false)
    if (!canLeaveChat()) return
    const request = {}
    pendingOpen.current = request
    const page = await call('readChat', { id })
    if (pendingOpen.current !== request) return
    selectThread(sessionTag, id, page)
    closeHistory()
  }
  function closeHistory() {
    pendingOpen.current = null
    setSidebar(false)
  }
  async function loadEarlier() {
    const current = thread.current
    if (loadingEarlier || !current || !before) return
    setLoadingEarlier(true)
    try {
      const page = await call('readChat', { id: current.id, before })
      if (thread.current !== current) return
      oldHeight.current = scroll.current.scrollHeight - scroll.current.scrollTop
      setMessages((list) => [...historicalMessages(page), ...list])
      setBefore(page.before)
      setHistoryError('')
    } catch {
      setHistoryError('Couldn’t load earlier messages. Please try again.')
    } finally {
      setLoadingEarlier(false)
    }
  }
  async function run(fn) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      if (fn) await fn()
    } catch (e) {
      const message = e.message
      if (/STALE_CART|SWITCH_REQUIRED|ONE_RESTAURANT_ONLY/.test(message)) {
        setModal(false)
        retirePicks()
        const refreshed = await call('me').catch(() => null)
        if (!refreshed)
          return say(
            'I couldn’t refresh your cart. Reload before making another change.',
          )
        sync(refreshed)
        return say(
          'Your cart changed in another tab. I refreshed it. Please review it before trying again.',
        )
      }
      if (
        /PREVIEW_REQUIRED|BILL_CHANGED|UNAVAILABLE|RESTRICTED|TOO_LATE_TO_CANCEL|QUANTITY_LIMIT|Interrupted|interrupted|ETA_EXCEEDED|BUDGET_EXCEEDED/.test(
          message,
        )
      ) {
        setQuote(null)
        const fresh = await call('me').catch(() => null)
        if (fresh) {
          sync(fresh)
          setOrders((list) =>
            list.map(
              (o) => fresh.orders.find((x) => x.order_id === o.order_id) ?? o,
            ),
          )
        }
      }
      say(
        /TOO_LATE_TO_CANCEL/.test(message)
          ? 'The kitchen has started preparing this order. It can no longer be cancelled.'
          : /QUANTITY_LIMIT/.test(message)
            ? 'Choose between 1 and 99 servings.'
            : /ETA_EXCEEDED/.test(message)
              ? 'That would arrive later than your time limit. Try a faster dish or edit preferences.'
              : /BUDGET/.test(message)
                ? 'That would go over your budget. Try fewer servings or a cheaper dish.'
                : /401|Unauthorized|expired token/.test(message)
                  ? 'Your session expired. Start a new chat to reconnect.'
                  : /PREVIEW_REQUIRED|BILL_CHANGED/.test(message)
                    ? 'That bill expired or changed. Please review the cart again.'
                    : /UNAVAILABLE|RESTRICTED/.test(message)
                      ? 'That dish is no longer available for your preferences.'
                      : 'I couldn’t complete that request. Please try again.',
      )
      setDrawer(false)
    } finally {
      await saveChat()
      setBusy(false)
      lock.current = false
      setTrace('')
    }
  }
  function retirePicks() {
    setMessages((list) => list.map(retireMenu))
  }
  function checkSavedDish(dish) {
    run(async () => {
      setTrace('Checking the current menu at ' + dish.restaurant + '…')
      const result = await call('refreshDish', {
        ...dish,
        version: cart.version,
      })
      retirePicks()
      say(result.message, {
        search: true,
        picks: result.picks,
        followUp: result.followUp,
        tools: result.trace.join(' → '),
      })
    })
  }
  function updateOrder(next) {
    setHistory((list) =>
      list.some((o) => o.order_id === next.order_id)
        ? list.map((o) => orderStatus(o, next))
        : [next, ...list],
    )
    setOrders((list) =>
      list.some((o) => o.order_id === next.order_id)
        ? list.map((o) => orderStatus(o, next))
        : [next, ...list],
    )
  }
  async function clearSearch() {
    sync(await call('clearSearch', { version: cart.version }))
    retirePicks()
    say(
      'Cleared the search price, time and spice filters. I kept your cart, diet, exclusions and saved maximum.',
    )
  }
  function sync(me) {
    if (me.orders) setHistory(me.orders)
    setProfile(me.profile)
    setCart(me.cart)
    setDrafts(me.drafts)
    setFilters(me.limits)
    setQuote(null)
  }
  function load(me, id = null, page = null, remember = true) {
    sync(me)
    setEmail(me.email)
    setSessionTag(me.sessionTag)
    setOrders(
      me.orders.filter((o) => !['CANCELLED', 'DELIVERED'].includes(o.status)),
    )
    selectThread(me.sessionTag, id, page, remember)
    setAccount(false)
    setSidebar(false)
    setModal(false)
    setInput('')
    setDrawer(false)
  }
  async function restore(me, keepGuestChats = false) {
    const preferred = keepGuestChats ? thread.current?.id : undefined
    try {
      const { id, page } = await resumeThread(me.sessionTag, api, preferred)
      load(me, id, page)
    } catch (error) {
      load(me, null, null, error.message === 'CHAT_NOT_FOUND')
      setHistoryError(
        error.message === 'CHAT_NOT_FOUND'
          ? 'That chat was deleted. Open Chat history to choose another.'
          : 'Couldn’t reopen the last chat. Check Chat history.',
      )
    }
  }
  function reset() {
    run(async () => {
      if (!sessionTag) return restore(await openSession(navigator.locks))
      if (!canLeaveChat()) return
      if (
        (cart.items.length || drafts.length) &&
        !window.confirm(
          'Start a new chat and clear all restaurant selections? Saved chats, preferences and orders will stay.',
        )
      )
        return
      load({ ...(await call('reset', { version: cart.version })), sessionTag })
    })
  }
  function savePreferences(p, remove, warn) {
    run(async () => {
      let result
      try {
        result = await call('profile', {
          version: cart.version,
          profile: p,
          remove,
        })
      } catch (error) {
        setModal(false)
        throw error
      }
      if (result.incompatible) return warn(result.incompatible)
      sync(result)
      setModal(false)
      retirePicks()
      say(
        'Preferences saved. I’ll use your new settings for this chat.' +
          (remove.length ? ' I removed the listed dishes.' : '') +
          (result.cart.conflicts.includes('BUDGET_EXCEEDED')
            ? ' Your cart is above the new maximum. Reduce the quantities before checkout.'
            : '') +
          (result.cart.items.length
            ? ' Review the updated bill before confirming.'
            : ''),
      )
    })
  }
  function withBudget(items, apply) {
    const cost = budgetDecision(items, profile, filters)
    if (!cost) return apply()
    const restaurant =
      items[0].r?.name ??
      [cart, ...drafts].find(
        (b) => b.items[0]?.restaurant_id === items[0].restaurant_id,
      )?.restaurant_name
    setDecision({ ...cost, restaurant, apply })
  }
  function saveLines(items, approved_total_paise) {
    return call('edit', {
      version: cart.version,
      items: items.map((d) => line(d, d.quantity)),
      approved_total_paise,
    })
  }
  async function switchDraft(restaurant_id, dish, discard = false) {
    setPendingDish(null)
    const saved = drafts.find((b) => b.items[0].restaurant_id === restaurant_id)
    let items = discard ? [] : (saved?.items ?? [])
    if (dish) {
      const existing = items.find((d) => d.id === dish.id)
      items = withQuantity(
        items,
        dish,
        (existing?.quantity ?? 0) + (dish.servings ?? 1),
        true,
      )
    }
    // Reopen an over-budget draft for reductions without approving a new bill.
    const editOnly =
      !dish &&
      !discard &&
      (budgetDecision(items, profile, filters)?.hard ||
        saved?.conflicts.some((reason) => reason !== 'BUDGET_EXCEEDED'))
    return withBudget(editOnly ? [] : items, async (approved_total_paise) => {
      const result = await call('draft', {
        version: cart.version,
        restaurant_id,
        add: dish && line(dish, dish.servings ?? 1),
        discard,
        approved_total_paise,
      })
      sync(result)
      say(
        discard
          ? 'Removed that saved selection.'
          : 'Your active cart is now with ' +
              result.cart.restaurant_name +
              '. Its total is ' +
              money(result.cart.total_paise) +
              '.' +
              (result.drafts.length
                ? ' You can switch back under Saved for later.'
                : ''),
      )
    })
  }
  useEffect(() => {
    if (!historyError) return
    const warn = (event) => {
      if (!thread.current?.queue.length) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [historyError])
  useEffect(() => {
    const changed = (event) => {
      if (event.key === 'twiggy-account-change') window.location.reload()
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  useEffect(() => {
    if (init.current) return
    init.current = true
    try {
      sessionStorage.removeItem('twiggy')
    } catch {}
    openSession(navigator.locks)
      .then((me) => restore(me))
      .catch(() => say('Connection failed. Start a new chat to retry.'))
  }, [])
  useEffect(() => {
    const history = scroll.current
    if (!history) return
    if (!messages.length && !orders.length) {
      history.scrollTop = 0
      return
    }
    if (oldHeight.current !== null) {
      history.scrollTop = history.scrollHeight - oldHeight.current
      oldHeight.current = null
      return
    }
    // Keep the speaker and the first dish visible when a reply fills the chat.
    const menu = latestMenu.current
    if (!busy && menu)
      history.scrollTop +=
        menu.getBoundingClientRect().top -
        history.getBoundingClientRect().top -
        12
    else history.scrollTop = history.scrollHeight
  }, [messages, busy, trace])
  const activeIds = orders
    .filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status))
    .map((o) => o.order_id)
    .join(',')
  useEffect(() => {
    if (!activeIds) return
    let stopped = false,
      timer
    const poll = async () => {
      try {
        const rows = activeIds.includes(',')
          ? (await call('me')).orders
          : [await call('track_order', { order_id: activeIds })]
        if (!stopped)
          setOrders((list) =>
            list.map((o) => {
              const fresh = rows.find((row) => row.order_id === o.order_id)
              return fresh ? orderStatus(o, fresh) : o
            }),
          )
      } catch {
      } finally {
        if (!stopped) timer = setTimeout(poll, 5000)
      }
    }
    timer = setTimeout(poll, 5000)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [sessionTag, activeIds])
  function check(items, f = filters) {
    // Spice describes the next suggestion. It doesn't invalidate earlier picks.
    if (items.some((d) => !matches(d, { ...f, spice: undefined })))
      throw Error('RESTRICTED')
  }
  async function change(d, q, add = false) {
    if (q > 99) throw Error('QUANTITY_LIMIT')
    if (
      add &&
      (cart.items.some((x) => x.restaurant_id !== d.restaurant_id) ||
        drafts.some((b) => b.items[0].restaurant_id === d.restaurant_id))
    ) {
      if (cart.items.length) return setPendingDish(d)
      return switchDraft(d.restaurant_id, d)
    }
    const items = withQuantity(cart.items, d, q, add)
    if (items.some((x) => x.restaurant_id !== d.restaurant_id))
      return say(
        'Your cart is with another restaurant. Remove those items first if you’d like to switch.',
      )
    const existing = cart.items.find((x) => x.id === d.id)
    const reducing = q < (existing?.quantity ?? 0)
    if (!reducing) check(items)
    return withBudget(reducing ? [] : items, async (approved) => {
      const useMcp = add && !approved
      const c = useMcp
        ? await call('add_to_cart', {
            ...line(d, d.servings ?? 1),
            version: cart.version,
          })
        : existing
          ? await call('quantity', {
              version: cart.version,
              ...line(d, q),
              approved_total_paise: approved,
            })
          : await saveLines(items, approved)
      setQuote(null)
      setCart(c)
      setFilters(c.limits)
      say(
        q
          ? d.name +
              ' × ' +
              q +
              ' in your cart. Your total is ' +
              money(c.total_paise) +
              '.'
          : 'Removed ' + d.name + '.',
        {
          tools: useMcp
            ? 'add_to_cart'
            : existing
              ? 'Update quantity'
              : 'Update cart',
        },
      )
    })
  }
  async function review() {
    setDrawer(false)
    setQuote(null)
    if (!cart.items.length)
      return say('Your cart is empty. What would you like to eat?')
    check(cart.items)
    return withBudget(cart.items, async (approved) => {
      let version = cart.version
      if (approved) {
        const c = await saveLines(cart.items, approved)
        version = c.version
        setFilters(c.limits)
        setCart(c)
        setQuote(null)
      }
      const q = await call('preview_order', { version })
      if (q.receipt.estimated_minutes > filters.eta)
        return say(
          'This would arrive later than you asked. Try a quicker dish.',
        )
      setQuote(q)
      setCart(q.receipt)
      say('Does this bill look right? Say “yes” to place the demo order.', {
        bill: q.receipt,
        tools: 'preview_order',
      })
    })
  }
  async function confirm() {
    if (!quote)
      return say('Review your cart first so you can confirm the exact bill.')
    const result = await call('confirm', {
      confirmation_id: quote.confirmation_id,
      extra: !!quote.extra,
    })
    if (result.second_confirmation) {
      setQuote({ ...quote, extra: true })
      return say(
        'Your total is over ₹2,000. Please confirm once more to place the order.',
        {
          tools: 'place_order',
        },
      )
    }
    setQuote(null)
    retirePicks()
    updateOrder(result)
    sync(await call('me'))
    say('Your demo order is in. I’ll keep you posted here.', {
      tools: 'place_order',
    })
  }
  async function discover(text, f, swap) {
    const rows = []
    let count = 0,
      total = 0
    await api(
      sessionTag,
      'discover',
      { restaurant: cart.items[0]?.restaurant_id },
      (row) => {
        if (row.error) throw Error(row.error)
        if (row.count !== undefined) total = row.count
        else {
          count++
          for (const d of row.dishes) rows.push({ ...d, r: row.r })
        }
        setTrace('Genie is checking menus…')
      },
    )
    const picks = rank(rows, text, f)
      .filter(
        (d) =>
          !swap ||
          (!cart.items.some((x) => x.id === d.id) &&
            d.spice_level < swap.spice_level),
      )
      .filter((d, i, a) => a.findIndex((x) => x.name === d.name) === i)
      .slice(0, 4)
    const tools = 'search_restaurants → get_menu × ' + count
    if (!picks.length)
      return say(
        !total
          ? 'No restaurants are available here right now. Try another city or check opening hours.'
          : 'No matching meals within your preferences. Try a different dish or start a new chat to reset search limits.',
        { tools },
      )
    if (swap) {
      const d = picks[0]
      const updated = cart.items.map((item) =>
        item.id === swap.id ? { ...d, quantity: item.quantity } : item,
      )
      check(updated, { ...f, spice: undefined })
      return withBudget(updated, async (approved) => {
        const c = await saveLines(updated, approved)
        setCart(c)
        setFilters(c.limits)
        return say(
          'Swapped ' +
            swap.name +
            ' for ' +
            d.name +
            '. The new total is ' +
            money(c.total_paise) +
            '.',
          { tools: tools + ' → PUT /api/cart' },
        )
      })
    }
    say(
      'Here are my picks' +
        (cart.items.length ? ' from your cart’s restaurant' : '') +
        '. Prices include tax and delivery for one serving.',
      { picks, tools },
    )
  }
  function send(raw) {
    const text = raw.trim()
    if (!text || busy) return
    setInput('')
    setDrawer(false)
    run(async () => {
      say(text, { user: true })
      await saveChat()
      const rawReply = text.toLowerCase().replace(/[.!?]+$/, '')
      if (/^(yes|confirm|yes please|place order)$/.test(rawReply))
        return confirm()
      const t = normalizeRequest(text)
      if (
        /^(?:(?:change|edit|update|set) (?:my )?)?(?:meal preferences?|food preferences?|preferences?|diet|allergens?|budget)(?: to .+)?$/.test(
          t,
        )
      )
        return setModal(true)
      if (quote)
        await call('decline', { confirmation_id: quote.confirmation_id })
      setQuote(null)
      const clarification = exclusionClarification(t)
      if (clarification) {
        retirePicks()
        return say(clarification, { search: true })
      }
      if (/^(?:clear|reset|remove) (?:my |the )?(?:search )?filters?$/.test(t))
        return clearSearch()
      if (/^(no|stop|cancel|do not order)$/.test(t))
        return say('Okay, I won’t place an order.')
      if (/^cancel (?:my |the )?order$/.test(t)) {
        return say(
          orders.some((o) => ['PLACED', 'ACCEPTED'].includes(o.status))
            ? 'Choose Cancel order next to the restaurant below. I haven’t cancelled anything yet.'
            : 'There’s no order that can be cancelled right now.',
        )
      }
      if (
        /^(track|track (?:my )?orders?|where (?:is|are) my orders?)$/.test(t)
      ) {
        const latest = (await call('me')).orders
        if (!latest.length) return say('You haven’t placed an order yet.')
        const active = latest.filter(
          (o) => !['DELIVERED', 'CANCELLED'].includes(o.status),
        )
        setOrders(active.length ? active : latest.slice(0, 1))
        return say(
          active.length
            ? 'Here are your active orders.'
            : 'Here’s your latest order.',
        )
      }
      if (/^(checkout|review|preview|review order|preview order)$/.test(t))
        return review()
      if (/^(order dinner|order food|hi|hello|order|dinner|lunch)$/.test(t))
        return say(
          'What kind of meal would you like? Try a dish, cuisine or spice level.',
        )
      const qty = t.match(
        /^(?:make it|change to|set quantity to) (one|two|three|\d+)$/,
      )
      if (qty || /^remove /.test(t)) {
        if (qty && Number(qty[1]) === 0)
          return say('Choose 1 to 99 servings, or use Remove to delete a dish.')
        const choices = qty
          ? cart.items
          : cart.items.filter((d) =>
              d.name.toLowerCase().includes(t.replace(/^remove (the )?/, '')),
            )
        if (choices.length !== 1)
          return say(
            'Which dish do you mean? You can edit each quantity in your cart.',
          )
        return change(
          choices[0],
          qty ? { one: 1, two: 2, three: 3 }[qty[1]] || Number(qty[1]) : 0,
        )
      }
      const swap = t.match(
        /^swap (?:the )?(.+?) for (?:something )?less spicy$/,
      )
      if (swap) {
        const found = cart.items.filter((x) =>
          x.name.toLowerCase().includes(swap[1]),
        )
        if (found.length !== 1)
          return say('Which item in your cart should I swap?')
        return discover('', { ...filters, spice: undefined }, found[0])
      }

      const choice = t.match(
        /^(?:add|order) (?:the )?(first|second|third|fourth|1|2|3|4)(?: one)?$/,
      )
      if (choice) {
        const index =
          ({ first: 1, second: 2, third: 3, fourth: 4 }[choice[1]] ||
            Number(choice[1])) - 1
        const d = latestPick(messages, index)
        if (!d && messages.findLast((m) => m.search)?.previews)
          return say(
            'Those dishes are for later. Search again once the kitchens open to order.',
          )
        if (!d) return say('Which meal would you like me to look up?')
        return change(
          d,
          (cart.items.find((x) => x.id === d.id)?.quantity || 0) +
            (d.servings ?? 1),
          true,
        )
      }
      let response
      await api(sessionTag, 'turn', { text, version: cart.version }, (row) => {
        if (row.error) throw Error(row.error)
        if (row.reply)
          setTrace((old) =>
            old.startsWith('Genie · ')
              ? old + row.reply
              : 'Genie · ' + row.reply,
          )
        if (row.progress)
          setTrace(
            row.progress === 'get_menu' || row.progress === 'search_restaurants'
              ? 'Genie is checking menus…'
              : 'Genie is working on it…',
          )
        if (row.result) response = row.result
      })
      if (!response) throw Error('Interrupted')
      const {
        kind,
        message,
        picks,
        followUp,
        cart: updated,
        limits,
        quote: bill,
        plan,
        trace: steps,
        order: tracked,
      } = response
      if (limits || updated) {
        const fresh = await call('me')
        if (fresh.cart.version !== (updated?.version ?? cart.version + 1))
          throw Error('STALE_CART')
        sync(fresh)
      }
      if (tracked) updateOrder(tracked)
      const search = !['view', 'track', 'edit'].includes(kind)
      if (search) retirePicks()
      if (bill) setQuote(bill)
      const tools = [
        ...(plan ? [plan.fallback ? 'Menu' : 'Qwen 2.5'] : []),
        ...Array.from(new Set(steps)).map(
          (k) =>
            k +
            (steps.filter((x) => x === k).length > 1
              ? ' × ' + steps.filter((x) => x === k).length
              : ''),
        ),
      ].join(' → ')
      say(message, {
        search,
        picks,
        previews: response.previews,
        opening: response.opening,
        followUp,
        bill: bill?.receipt || (kind === 'view' ? updated : null),
        tools,
      })
    })
  }
  const edit = (d, q) => run(() => change(d, q))
  const count = cart.items.reduce((s, d) => s + d.quantity, 0)
  const totalCount = drafts.reduce(
    (n, b) => n + b.items.reduce((s, d) => s + d.quantity, 0),
    count,
  )
  const currentProfile = mealPreferences(profile, filters)
  const hasRecentMeals = history
    .slice(0, 10)
    .some((o) => o.status !== 'CANCELLED')
  const shortcuts = hasRecentMeals
    ? [[Clock3, 'Order again', 'Show my usual', 'gold'], ...prompts.slice(0, 3)]
    : prompts
  const cityButton = (
    <button
      className="city"
      disabled={busy || !sessionTag}
      onClick={() => setModal(true)}
    >
      <MapPin size={17} />
      {profile.city}
      <ChevronDown size={15} />
    </button>
  )
  const preferences = (
    <button
      title="Edit meal preferences and delivery address"
      aria-label="Edit meal preferences"
      className="prefs"
      disabled={busy || !sessionTag}
      onClick={() => setModal(true)}
    >
      <Leaf size={15} />
      <span className="prefsLabel">Edit preferences</span>
      {diets[currentProfile.diet]} <i />{' '}
      {profile.budget
        ? money(profile.budget * 100) + ' max'
        : 'No saved maximum'}{' '}
      {currentProfile.allergens.length > 0 &&
        ' · ' + currentProfile.allergens.length + ' excluded'}
      <SlidersHorizontal size={15} />
    </button>
  )
  return (
    <>
      <header>
        <div className="brand">
          <Genie size={44} />
          Twiggy <b>Genie</b>
        </div>
        {cityButton}
        <div className="grow" />
        <button
          disabled={busy}
          className="new"
          aria-label="New chat"
          title="Start a new chat"
          onClick={reset}
        >
          <Plus size={17} /> <span>New chat</span>
        </button>
        <button
          className="mobile"
          onClick={() => setDrawer(true)}
          aria-label="Cart"
          title={
            count +
            ' in your cart, ' +
            (totalCount - count) +
            ' saved for later'
          }
        >
          <ShoppingBag size={21} />
          {count}
        </button>
        <button
          disabled={busy || !sessionTag}
          className="account"
          onClick={() => {
            if (!canLeaveChat()) return
            setAccount(true)
            if (email)
              call('me')
                .then((m) => setHistory(m.orders))
                .catch(() => {})
          }}
        >
          {email ? 'Account' : 'Sign in'}
        </button>
      </header>
      <main>
        <section className="chat" aria-label="Genie chat">
          <div className="chathead">
            <button
              className="online"
              aria-label="Genie chat history"
              title="Open chat history"
              aria-haspopup="dialog"
              aria-expanded={sidebar}
              disabled={busy || !sessionTag || loadingEarlier}
              onClick={() => setSidebar(true)}
            >
              <PanelLeft size={19} /> <span>Genie chat</span>
            </button>
            {cityButton}
            {preferences}
          </div>
          {(filters.cap != null || filters.eta || filters.spice) && (
            <div className="searchBudget">
              <span>
                {[
                  filters.cap != null && 'Suggestions ' + capLabel(filters.cap),
                  filters.eta && 'Within ' + filters.eta + ' min',
                  filters.spice && (filters.spice === 1 ? 'Spicy' : 'Mild'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(clearSearch)}
              >
                Clear filters
              </button>
            </div>
          )}
          {historyError && (
            <div className="historyWarning" role="status">
              {historyError}
              {thread.current?.queue.length ? (
                <button disabled={busy} onClick={() => run()}>
                  Retry save
                </button>
              ) : (
                <button onClick={() => setHistoryError('')}>Dismiss</button>
              )}
            </div>
          )}
          <div className="history" aria-live="polite" ref={scroll}>
            {!messages.length && !orders.length ? (
              <div className="welcome">
                <Genie size={128} />
                <h1>
                  What sounds <em>good?</em>
                </h1>
                <p>
                  Tell me what you’re craving. I’ll check menus in{' '}
                  {profile.city}. Try English, Hinglish or Tanglish.
                </p>
                <div className="prompts">
                  {shortcuts.map(([Icon, title, query, color]) => (
                    <button
                      disabled={!sessionTag || busy}
                      key={title}
                      onClick={() => send(query)}
                    >
                      <span className={color}>
                        <Icon size={20} />
                      </span>
                      <div>
                        <strong>{title}</strong>
                        <small>{query}</small>
                      </div>
                      <ArrowUpRight size={17} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="thread">
                {before && (
                  <button
                    className="link"
                    disabled={loadingEarlier || busy}
                    onClick={loadEarlier}
                  >
                    {loadingEarlier ? 'Loading…' : 'Load earlier messages'}
                  </button>
                )}
                {messages.map((m, i) =>
                  m.user ? (
                    <div className="user" key={i}>
                      {m.text}
                    </div>
                  ) : (
                    <article
                      key={i}
                      ref={
                        i === messages.length - 1 && (m.picks || m.previews)
                          ? latestMenu
                          : null
                      }
                    >
                      <Genie size={40} />
                      <div>
                        <strong className="speaker">Genie</strong>
                        {m.text}
                        {m.details && (
                          <SavedDetails
                            details={m.details}
                            hours={m.hours}
                            now={now}
                            busy={busy}
                            onCheck={checkSavedDish}
                          />
                        )}
                        {m.followUp && i === messages.length - 1 && (
                          <div>
                            <button
                              type="button"
                              className="link"
                              disabled={busy}
                              onClick={() => send(m.followUp)}
                            >
                              {m.followUp}
                            </button>
                          </div>
                        )}
                        {m.stale && (
                          <small>Earlier suggestions · Search updated</small>
                        )}
                        {m.previews && (
                          <div className="upcoming">
                            <div className="opening">
                              <Clock3 size={15} /> Opens at {m.opening}
                            </div>
                            {m.previews.map((d) => (
                              <div className="later" key={d.id}>
                                <div>
                                  <strong>
                                    {d.servings > 1 && d.servings + ' × '}
                                    {d.name}
                                  </strong>
                                  <small>{d.r.name}</small>
                                  <KitchenHours
                                    schedule={d.r.open_hours}
                                    now={now}
                                  />
                                  <DishDetails dish={d} />
                                </div>
                                <strong>{money(d.total_paise)}</strong>
                              </div>
                            ))}
                          </div>
                        )}
                        {m.picks?.map((d) => (
                          <div className="dish" key={d.id}>
                            <div>
                              <strong>{d.name}</strong>
                              {d.recentOrders && (
                                <small className="orderedBefore">
                                  {d.recentOrders === 1
                                    ? 'Ordered before'
                                    : 'In ' + d.recentOrders + ' recent orders'}
                                </small>
                              )}
                              <small>
                                {d.r.name} · ★ {d.rating} · ~
                                {d.estimated_minutes} min
                              </small>
                              <KitchenHours
                                schedule={d.r.open_hours}
                                now={now}
                              />
                              <DishDetails dish={d} />
                              <small className="dishPrice">
                                {money(d.price * 100 * (d.servings ?? 1))} food
                                + {money(d.price * 5 * (d.servings ?? 1))} tax +
                                ₹20 delivery
                              </small>
                            </div>
                            <button
                              disabled={
                                busy ||
                                m.stale ||
                                serviceHours(d.r.open_hours, now)?.open ===
                                  false
                              }
                              aria-label={
                                'Add ' +
                                d.name +
                                ' from ' +
                                d.r.name +
                                ', ' +
                                money(d.total_paise) +
                                ' for ' +
                                (d.servings ?? 1) +
                                ' delivered'
                              }
                              onClick={() =>
                                run(() =>
                                  change(
                                    d,
                                    (cart.items.find((x) => x.id === d.id)
                                      ?.quantity || 0) + (d.servings ?? 1),
                                    true,
                                  ),
                                )
                              }
                            >
                              <Plus size={15} /> Add{' '}
                              {d.servings > 1 ? '× ' + d.servings : ''} ·{' '}
                              {money(d.total_paise)}
                            </button>
                          </div>
                        ))}
                        {m.bill && <Bill cart={m.bill} detail />}
                        {m.tools && (
                          <details className="steps">
                            <summary>View steps</summary>
                            <code>{m.tools}</code>
                          </details>
                        )}
                      </div>
                    </article>
                  ),
                )}
                {messages.at(-1)?.saved && (
                  <small className="savedNotice">
                    Saved chat · Your current cart and filters still apply.
                  </small>
                )}
                {busy && (
                  <small className="progress" role="status">
                    <LoaderCircle className="spin" size={16} />
                    {trace || 'Genie is checking…'}
                  </small>
                )}
                {quote && !busy && (
                  <QuoteActions
                    quote={quote}
                    send={send}
                    review={() => run(review)}
                  />
                )}
                {orders.map((order) => (
                  <div className="tracking" key={order.order_id}>
                    <strong>
                      {order.receipt.restaurant_name} ·{' '}
                      {orderLabels[order.status]}
                    </strong>
                    {order.remaining_minutes > 0 &&
                      ' · ~' + order.remaining_minutes + ' min'}{' '}
                    · {money(order.receipt.total_paise)}
                    {['PLACED', 'ACCEPTED'].includes(order.status) && (
                      <button
                        disabled={busy}
                        aria-label={
                          'Cancel order from ' +
                          order.receipt.restaurant_name +
                          ' for ' +
                          money(order.receipt.total_paise)
                        }
                        onClick={() =>
                          run(async () =>
                            updateOrder(
                              await call('cancel_order', {
                                order_id: order.order_id,
                              }),
                            ),
                          )
                        }
                      >
                        Cancel order
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="bottom">
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault()
                send(input)
              }}
            >
              <input
                aria-label="Message Genie"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={500}
                placeholder={
                  hasRecentMeals
                    ? 'Try “show my usual”'
                    : 'Try “₹300 kulla kaarama venum”'
                }
              />
              <button
                aria-label="Send"
                disabled={!input.trim() || busy || !sessionTag}
              >
                <ArrowUp />
              </button>
            </form>
            <small>
              <ShieldCheck size={14} /> Demo only. You’ll review the bill before
              you confirm.
            </small>
          </div>
        </section>
        {drawer && (
          <div className="shade backdrop" onClick={() => setDrawer(false)} />
        )}
        <aside className={drawer ? 'open' : ''}>
          <div className="carthead">
            <ShoppingBag size={21} />
            Your cart <span>{count}</span>
            <button
              className="mobile"
              aria-label="Close cart"
              onClick={() => setDrawer(false)}
            >
              <X />
            </button>
          </div>
          {!totalCount ? (
            <div className="empty">
              <Tiffin />
              <h3>Your cart is empty</h3>
              <p>
                Pick a dish in the chat to see the full price, including tax and
                delivery.
              </p>
            </div>
          ) : (
            <div className="lines">
              {count > 0 && (
                <div className="kitchen">
                  {cart.restaurant_name}
                  <small>Active order · One restaurant per bill</small>
                  {filters.profile_budget_for?.includes(
                    cart.items[0].restaurant_id,
                  ) && (
                    <small>
                      Using your {money(profile.budget * 100)} saved maximum
                    </small>
                  )}
                </div>
              )}
              {cart.conflicts?.length === 1 &&
              cart.conflicts[0] === 'BUDGET_EXCEEDED' ? (
                <p className="cartWarning">
                  {cart.total_paise > profile.budget * 100
                    ? 'Your cart exceeds your saved maximum. Reduce the quantity or edit preferences.'
                    : 'Your cart exceeds your search budget. Review the order to choose which limit to use.'}
                </p>
              ) : (
                !!cart.conflicts?.length && (
                  <p className="cartWarning">
                    This order doesn’t meet your current limits or availability.
                    Edit preferences or remove items to continue.
                  </p>
                )
              )}
              {cart.items.map((d) => (
                <div className="item" key={d.id} data-dish-id={d.id}>
                  <strong>{d.name}</strong>
                  <small className="unitPrice">
                    {money(d.price * 100)} each
                  </small>
                  <div className="row">
                    <div className="step">
                      <button
                        disabled={busy}
                        aria-label={
                          (d.quantity === 1
                            ? 'Remove '
                            : 'Decrease quantity of ') + d.name
                        }
                        onClick={() => edit(d, d.quantity - 1)}
                      >
                        {d.quantity === 1 ? (
                          <Trash2 size={14} />
                        ) : (
                          <Minus size={14} />
                        )}
                      </button>
                      <output aria-label={'Quantity of ' + d.name}>
                        {d.quantity}
                      </output>
                      <button
                        disabled={busy || d.quantity >= 99}
                        aria-label={'Increase quantity of ' + d.name}
                        onClick={() => edit(d, d.quantity + 1)}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                    {money(d.price * d.quantity * 100)}
                  </div>
                </div>
              ))}
              {!!drafts.length && (
                <section
                  className="drafts"
                  aria-label="Saved restaurant selections"
                >
                  <h3>Saved for later · {totalCount - count}</h3>
                  <small>Separate bills and delivery fees</small>
                  {drafts.map((b) => {
                    const id = b.items[0].restaurant_id
                    return (
                      <div className="saved" key={id}>
                        <strong>{b.restaurant_name}</strong>
                        <small>
                          {b.items
                            .map((d) => d.quantity + ' × ' + d.name)
                            .join(', ')}
                        </small>
                        <div className="row">
                          <span>
                            {money(b.total_paise)} · ~{b.estimated_minutes} min
                          </span>
                          <button
                            className="switch"
                            disabled={busy}
                            aria-label={'Switch to ' + b.restaurant_name}
                            onClick={() => run(() => switchDraft(id))}
                          >
                            Switch
                          </button>
                          <button
                            disabled={busy}
                            aria-label={'Discard ' + b.restaurant_name}
                            onClick={() => {
                              if (
                                window.confirm(
                                  'Remove your saved items from ' +
                                    b.restaurant_name +
                                    '?',
                                )
                              )
                                run(() => switchDraft(id, undefined, true))
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </section>
              )}
            </div>
          )}
          <footer>
            <Bill cart={cart} />
            <button
              className="primary"
              disabled={
                !count ||
                busy ||
                cart.conflicts?.some((reason) => reason !== 'BUDGET_EXCEEDED')
              }
              onClick={() => run(review)}
            >
              Review order <ArrowUpRight size={17} />
            </button>
          </footer>
        </aside>
      </main>
      {sidebar && (
        <MealDialog
          title="Chat history"
          className="chatSidebar"
          close={closeHistory}
        >
          <ChatSidebar
            email={email}
            tag={sessionTag}
            current={thread.current?.id}
            close={closeHistory}
            newChat={() => {
              closeHistory()
              reset()
            }}
            signIn={() => {
              if (!canLeaveChat()) return
              closeHistory()
              setAccount(true)
            }}
            open={openChat}
            removed={(id) => {
              if (thread.current?.id === id) selectThread(sessionTag, null)
            }}
          />
        </MealDialog>
      )}
      {account && (
        <Account
          call={call}
          email={email}
          close={() => setAccount(false)}
          done={restore}
          history={history}
        />
      )}
      {modal && (
        <Profile
          profile={currentProfile}
          close={() => setModal(false)}
          save={savePreferences}
          busy={busy}
        />
      )}
      {decision && (
        <BudgetDialog
          decision={decision}
          close={() => setDecision(null)}
          approve={() => {
            setDecision(null)
            run(() => decision.apply(decision.total))
          }}
        />
      )}
      {pendingDish && (
        <MealDialog
          title="Switch restaurant"
          close={() => setPendingDish(null)}
        >
          <h2>Switch restaurant?</h2>
          <p>
            I’ll save your items from <strong>{cart.restaurant_name}</strong>{' '}
            and add {pendingDish.servings ?? 1} × {pendingDish.name} to your
            selection from <strong>{pendingDish.r.name}</strong>.
          </p>
          <p className="note">
            Each restaurant has its own bill, delivery fee and confirmation.
            Switch back any time in your cart.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(() => switchDraft(pendingDish.restaurant_id, pendingDish))
            }
          >
            Save and switch
          </button>
          <button className="link" onClick={() => setPendingDish(null)}>
            Keep current cart
          </button>
        </MealDialog>
      )}
    </>
  )
}

function Bill({ cart, detail }) {
  return (
    <div className="bill">
      {detail && (
        <strong>
          <MapPin size={15} /> {cart.restaurant_name} · {cart.destination} ·{' '}
          {cart.city}
        </strong>
      )}
      {detail &&
        cart.items.map((d) => (
          <div className="row" key={d.id}>
            {d.quantity} × {d.name}
            <span>{money(d.quantity * d.price * 100)}</span>
          </div>
        ))}
      {cart.items.length > 0 && (
        <>
          <div className="row">
            Items<span>{money(cart.subtotal_paise)}</span>
          </div>
          <div className="row">
            Delivery · ~{cart.estimated_minutes} min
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
