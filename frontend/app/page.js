'use client'
import { useState, useEffect, useRef } from 'react'
import {
  MapPin,
  ChevronDown,
  ArrowUp,
  ArrowUpRight,
  ShoppingBag,
  LayoutGrid,
  Soup,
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
import Home from './Home'
import GroupHost from './GroupHost'
import { normalizeRequest, selectionRequest } from './language.mjs'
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
  exclusionClarification,
  diets,
  mealPreferences,
  serviceHours,
  budgetDecision,
  deliveryGroups,
  matchingOffer,
  withQuantity,
  capLabel,
  money,
  line,
  api,
  openSession,
  rank,
  matches,
  resolveSelection,
  servingOffer,
  spiceLabels,
  orderStatus,
} from './agent.mjs'

const prompts = [
  [Flame, 'Something spicy', 'Spicy food under ₹300', 'orange'],
  [Timer, 'In a hurry?', 'Food within 30 minutes', 'green'],
  [IndianRupee, 'Pocket-friendly', 'Meals under ₹200', 'blue'],
  [Star, 'Local favourites', 'Show me top rated dishes', 'gold'],
]
const orderLabels = {
  PLACED: 'Order placed',
  ACCEPTED: 'Accepted by the kitchen',
  PREPARING: 'In the kitchen',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
}

function CartToast({ notice }) {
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

function BudgetDialog({ decision, close, approve, edit }) {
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

function Account({ email, close, history, call }) {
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
            {o.receipt.items.map((d) => d.quantity + ' × ' + d.name).join(', ')}
            <small>
              {orderLabels[o.status]} · {money(o.receipt.total_paise)}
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
  const [session, setSession] = useState(undefined)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    try {
      sessionStorage.removeItem('twiggy')
    } catch {}
    openSession()
      .then((me) => {
        if (active) setSession(me)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    const changed = (event) => {
      if (event.key === 'twiggy-account-change' || event.persisted)
        window.location.reload()
    }
    window.addEventListener('storage', changed)
    window.addEventListener('pageshow', changed)
    return () => {
      active = false
      window.removeEventListener('storage', changed)
      window.removeEventListener('pageshow', changed)
    }
  }, [])

  useEffect(() => {
    if (!session?.email) return
    // The cookie lifetime doesn't restart on refresh. Clear the entire chat
    // tree when the remaining database session time runs out, even if idle.
    const deadline = Date.now() + session.sessionSeconds * 1000
    const expire = () => {
      setSession(null)
      window.location.replace('/')
    }
    const timer = setTimeout(expire, session.sessionSeconds * 1000)
    const check = () => {
      if (document.hidden) return
      if (Date.now() >= deadline) return expire()
      api(session.sessionTag, 'checkSession').catch(() => {
        // The API reloads expired/changed sessions. A network outage isn't logout.
      })
    }
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [session])

  if (!session?.email || !session?.sessionTag)
    return (
      <Home
        checking={session === undefined}
        failed={failed}
        legacyTag={session?.legacyTag}
        signedIn={setSession}
      />
    )
  return <Chat key={session.sessionTag} initial={session} />
}

function Chat({ initial }) {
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
  const [profile, setProfile] = useState(initial.profile),
    [sessionTag, setSessionTag] = useState(''),
    [quick, setQuick] = useState(false),
    [decision, setDecision] = useState(null),
    [cart, setCart] = useState(initial.basket ?? initial.cart)
  const [messages, setMessages] = useState([]),
    [input, setInput] = useState(''),
    [busy, setBusy] = useState(false)
  const [modal, setModal] = useState(false),
    [drawer, setDrawer] = useState(false),
    [quote, setQuote] = useState(null)
  const [orders, setOrders] = useState([]),
    [trace, setTrace] = useState(''),
    [filters, setFilters] = useState(initial.limits)
  const [email, setEmail] = useState(null),
    [account, setAccount] = useState(false),
    [history, setHistory] = useState([])
  const [sidebar, setSidebar] = useState(false)
  const [before, setBefore] = useState(null)
  const [historyError, setHistoryError] = useState('')
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const [notice, setNotice] = useState(null)
  const [groupOpen, setGroupOpen] = useState(false)
  const lastAdded = useRef(null)
  const [pendingServings, setPendingServings] = useState(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 2500)
    return () => clearTimeout(timer)
  }, [notice])
  function notifyAdded(updated, id, quantity) {
    const item = updated.items.find((line) => line.id === id)
    if (!item || quantity <= 0) return
    lastAdded.current = id
    setPendingServings(null)
    setNotice((old) => ({
      name: item.name,
      quantity,
      seq: (old?.seq ?? 0) + 1,
    }))
  }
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
    setNotice(null)
    lastAdded.current = null
    setPendingServings(null)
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
    lastAdded.current = null
    setPendingServings(null)
    setMessages((list) => list.map(retireMenu))
  }
  function chooseDish(d) {
    return change(
      d,
      (cart.items.find((item) => item.id === d.id)?.quantity ?? 0) +
        (d.servings ?? 1),
      true,
    )
  }
  function checkPreview(d, open) {
    return recheck({
      name: d.name,
      restaurant: d.r.name,
      servings: d.servings ?? 1,
      id: d.id,
      previousPrice: open ? money(d.total_paise) : undefined,
    })
  }
  async function recheck(offer) {
    const { name, restaurant, servings } = offer
    setTrace('Checking the current menu at ' + restaurant + '…')
    const result = await call('refreshDish', {
      name,
      restaurant,
      servings,
      version: cart.version,
    })
    const fresh = matchingOffer(result.picks, offer)
    if (fresh) return chooseDish(fresh)
    retirePicks()
    say(
      result.picks && offer.previousPrice
        ? 'Please check the current menu and price before adding.'
        : result.message,
      {
        search: true,
        picks: result.picks,
        followUp: result.followUp,
        tools: result.trace.join(' → '),
      },
    )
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
    setCart(me.basket ?? me.cart)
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
  async function restore(me) {
    try {
      const { id, page } = await resumeThread(me.sessionTag, api)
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
      if (!sessionTag) return
      if (!canLeaveChat()) return
      if (
        cart.items.length &&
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
          ((result.basket ?? result.cart).conflicts.includes('BUDGET_EXCEEDED')
            ? ' Your cart is above the new maximum. Reduce the quantities before checkout.'
            : '') +
          ((result.basket ?? result.cart).items.length
            ? ' Review the updated bill before confirming.'
            : ''),
      )
    })
  }
  function withBudget(items, apply) {
    const cost = budgetDecision(items, profile, filters)
    if (!cost) return apply()
    setDecision({ ...cost, apply })
  }
  function saveLines(items, approved_total_paise) {
    return call('edit', {
      grouped: true,
      version: cart.version,
      items: items.map((d) => line(d, d.quantity)),
      approved_total_paise,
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
    if (init.current) return
    init.current = true
    restore(initial)
  }, [initial])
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
    const items = withQuantity(cart.items, d, q, add)
    const existing = cart.items.find((x) => x.id === d.id)
    const reducing = q < (existing?.quantity ?? 0)
    if (!reducing) check(items)
    return withBudget(reducing ? [] : items, async (approved) => {
      const useMcp = add && !approved
      const c = useMcp
        ? await call('add_to_cart', {
            ...line(d, d.servings ?? 1),
            grouped: true,
            version: cart.version,
          })
        : existing
          ? await call('quantity', {
              grouped: true,
              version: cart.version,
              ...line(d, q),
              approved_total_paise: approved,
            })
          : await saveLines(items, approved)
      setQuote(null)
      setCart(c)
      setFilters(c.limits)
      const delta = q - (existing?.quantity ?? 0)
      if (delta > 0) return notifyAdded(c, d.id, delta)
      setNotice(null)
      say(
        q
          ? 'Updated ' + d.name + ' to × ' + q + '.'
          : 'Removed ' + d.name + '.',
        { tools: 'Update quantity' },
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
      const q = await call('preview_order', { version, grouped: true })
      if (q.receipt.estimated_minutes > filters.eta)
        return say(
          'This would arrive later than you asked. Try a quicker dish.',
        )
      setQuote(q)
      setCart(q.receipt)
      say('Review your full bill before confirming your order.', {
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
    say('Your order is confirmed. I’ll keep you posted here.', {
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
      { restaurant: swap?.restaurant_id },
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
    say('Here are my picks. Prices include tax and delivery for one serving.', {
      picks,
      tools,
    })
  }
  function send(raw) {
    const text = raw.trim()
    if (!text || busy) return
    setInput('')
    setDrawer(false)
    // Keep pasted invitations out of chat history and model prompts.
    const invite = text.match(/\/group\/([a-zA-Z0-9_-]{32})(?![a-zA-Z0-9_-])/)
    if (invite) return setGroupOpen(invite[1])
    if (/^(?:start |open )?group order(?:ing)?$/i.test(text))
      return setGroupOpen(true)
    run(async () => {
      say(text, { user: true })
      await saveChat()
      const rawReply = text.toLowerCase().replace(/[.!?]+$/, '')
      if (/^(yes|confirm|yes please|place order)$/.test(rawReply))
        return confirm()
      const t = normalizeRequest(text)
      const selection = selectionRequest(t, pendingServings)
      setPendingServings(null)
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

      const menu = messages.findLast((m) => m.search || m.stale || m.picks)
      if (selection) {
        const match = resolveSelection(
          selection,
          menu,
          cart.items,
          lastAdded.current,
        )
        if (match) {
          const d = match.dish
          const open = serviceHours(d.r?.open_hours, now)?.open !== false
          return match.preview || !open ? checkPreview(d, open) : chooseDish(d)
        }
        if (menu?.picks?.length || menu?.previews?.length) {
          const servings = selection.servings ?? 1
          setPendingServings(servings)
          return say(
            'Which dish should I add × ' +
              servings +
              '? Tap a dish above or reply with its position, like “first” or “second”.',
          )
        }
        return say('Which meal would you like me to look up?')
      }
      let response
      await api(
        sessionTag,
        'turn',
        { text, version: cart.version, subject: menu?.subject },
        (row) => {
          if (row.error) throw Error(row.error)
          if (row.reply)
            setTrace((old) =>
              old.startsWith('Genie · ')
                ? old + row.reply
                : 'Genie · ' + row.reply,
            )
          if (row.progress)
            setTrace(
              row.progress === 'get_menu' ||
                row.progress === 'search_restaurants'
                ? 'Genie is checking menus…'
                : 'Genie is working on it…',
            )
          if (row.result) response = row.result
        },
      )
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
      if (kind === 'added' && updated) {
        setCart(updated)
        setFilters(updated.limits ?? limits)
        setQuote(null)
        retirePicks()
        notifyAdded(updated, response.added.id, response.added.quantity)
        return
      }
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
        subject: response.subject,
        picks,
        previews: response.previews,
        opening: response.opening,
        followUp,
        bill: bill?.receipt || (kind === 'view' ? updated : null),
        tools,
      })
    })
  }
  // Wait for the saved conversation before showing prompts or accepting input.
  if (!sessionTag)
    return (
      <div className="openingChat" role="status">
        <Genie size={84} />
        Opening your chat…
      </div>
    )

  const edit = (d, q) => run(() => change(d, q))
  const count = cart.items.reduce((s, d) => s + d.quantity, 0)
  const currentProfile = mealPreferences(profile, filters)
  const hasRecentMeals = history
    .slice(0, 10)
    .some((o) => o.status !== 'CANCELLED')
  const shortcuts = hasRecentMeals
    ? [[Clock3, 'Order again', 'Show my usual', 'gold'], ...prompts.slice(0, 3)]
    : prompts
  const dishes =
    currentProfile.diet === 'nonveg'
      ? [
          'Hyderabadi chicken biryani',
          'Mutton biryani',
          'Chicken curry',
          'Fish fry',
        ]
      : currentProfile.diet === 'jain'
        ? ['Jain food', 'Jain dosa']
        : ['Masala dosa', 'Paneer', 'Fried rice', 'Biryani']
  const quickPicks = [
    ...(hasRecentMeals ? [shortcuts[0]] : []),
    [Flame, 'Spicy under ₹300', prompts[0][2]],
    [Soup, 'Biryani', 'Show me biryani'],
    ...prompts.slice(1),
    ...dishes
      .filter((name) => name !== 'Biryani')
      .map((name) => [Soup, name, 'Show me ' + name]),
    [IndianRupee, 'Under ₹500', 'Meals under ₹500'],
    [Timer, 'Within 45 min', 'Food within 45 minutes'],
    [Leaf, 'Mild dishes', 'Show me mild food'],
    ...(count
      ? [
          [ShoppingBag, 'Review order', 'Review order'],
          [Soup, 'Other restaurants', 'Show me another restaurant'],
        ]
      : []),
    ...(orders.length ? [[Clock3, 'Track orders', 'Track my orders']] : []),
  ]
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
      <header className={notice && !drawer ? 'hasNotice' : undefined}>
        <div className="brand">
          <Genie size={44} />
          Twiggy <b>Genie</b>
        </div>
        {cityButton}
        <div className="grow" />
        <button
          disabled={busy || !sessionTag}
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
          title={count + ' in your cart'}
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
            call('me')
              .then((m) => setHistory(m.orders))
              .catch(() => {})
          }}
        >
          Account
        </button>
        {notice && !drawer && <CartToast notice={notice} />}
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
                  filters.cap != null &&
                    'Suggestions ' +
                      capLabel(
                        Math.min(
                          filters.cap,
                          profile.budget == null
                            ? Infinity
                            : profile.budget * 100 -
                                Number(!!profile.exclusive),
                        ),
                      ),
                  filters.eta &&
                    'Within ' +
                      Math.min(filters.eta, profile.max_eta ?? Infinity) +
                      ' min',
                  spiceLabels[filters.spice],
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
                            onCheck={(dish) => run(() => recheck(dish))}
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
                        {(m.picks ?? m.previews)?.map((dish) => {
                          const d = servingOffer(dish, pendingServings)
                          const open =
                            serviceHours(d.r.open_hours, now)?.open !== false
                          return (
                            <div className="dish" key={d.id}>
                              <div>
                                <strong>{d.name}</strong>
                                {d.recentOrders && (
                                  <small className="orderedBefore">
                                    {d.recentOrders === 1
                                      ? 'Ordered before'
                                      : 'In ' +
                                        d.recentOrders +
                                        ' recent orders'}
                                  </small>
                                )}
                                <small>
                                  {d.r.name} · ★ {d.rating}
                                  {open &&
                                    !m.previews &&
                                    d.estimated_minutes != null &&
                                    ' · ~' + d.estimated_minutes + ' min'}
                                </small>
                                <KitchenHours
                                  schedule={d.r.open_hours}
                                  now={now}
                                />
                                <DishDetails dish={d} />
                                <small className="dishPrice">
                                  {money(d.price * 100 * (d.servings ?? 1))}{' '}
                                  food +{' '}
                                  {money(d.price * 5 * (d.servings ?? 1))} tax +
                                  ₹20 delivery
                                </small>
                              </div>
                              <button
                                disabled={busy}
                                aria-label={
                                  (open ? 'Add ' : 'Check availability for ') +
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
                                    m.previews || !open
                                      ? checkPreview(d, open)
                                      : chooseDish(d),
                                  )
                                }
                              >
                                {open ? (
                                  <>
                                    <Plus size={15} /> Add{' '}
                                    {d.servings > 1 ? '× ' + d.servings : ''}
                                  </>
                                ) : (
                                  'Check availability'
                                )}{' '}
                                · {money(d.total_paise)}
                              </button>
                            </div>
                          )
                        })}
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
            {(messages.length > 0 || orders.length > 0) && !quote && (
              <div className="quickRail">
                <button
                  type="button"
                  aria-haspopup="dialog"
                  disabled={busy || !sessionTag}
                  onClick={() => setQuick(true)}
                >
                  <LayoutGrid size={16} />
                  All picks
                </button>
                <div role="group" aria-label="Quick suggestions">
                  {quickPicks.map(([Icon, label, query]) => (
                    <button
                      type="button"
                      disabled={busy || !sessionTag}
                      key={label}
                      onClick={() => send(query)}
                    >
                      <Icon size={15} />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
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
                placeholder="Ask Genie or tap a suggestion"
              />
              <button
                aria-label="Send"
                disabled={!input.trim() || busy || !sessionTag}
              >
                <ArrowUp />
              </button>
            </form>
            <GroupHost
              open={groupOpen}
              setOpen={setGroupOpen}
              call={call}
              disabled={busy || !sessionTag}
              cart={cart}
              onStale={() => run(async () => sync(await call('me')))}
              onImport={(c) =>
                run(async () => {
                  setCart(c)
                  setFilters(c.limits)
                  setQuote(null)
                  retirePicks()
                  setDrawer(true)
                  say('Group picks added. Check the combined bill before confirming.')
                })
              }
            />
            <small>
              <ShieldCheck size={14} /> Review your bill before confirming your
              order.
            </small>
          </div>
        </section>
        {drawer && (
          <div className="shade backdrop" onClick={() => setDrawer(false)} />
        )}
        <aside className={drawer ? 'open' : ''}>
          {notice && drawer && <CartToast notice={notice} />}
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
          {!count ? (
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
              {cart.deliveries && (
                <div className="combined">
                  One checkout · {cart.deliveries.length} deliveries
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
              {deliveryGroups(cart).map((group) => (
                <section key={group.restaurant_id}>
                  <div className="kitchen">
                    {group.restaurant_name}
                    <small>
                      {money(group.delivery_paise)} delivery{' '}
                      {group.estimated_minutes != null &&
                        '· ~' + group.estimated_minutes + ' min'}
                    </small>
                  </div>
                  {group.items.map((d) => (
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
                </section>
              ))}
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
          edit={() => {
            setDecision(null)
            setDrawer(false)
            setModal(true)
          }}
          close={() => setDecision(null)}
          approve={() => {
            setDecision(null)
            run(() => decision.apply(decision.total))
          }}
        />
      )}
      {quick && (
        <MealDialog title="Quick picks" close={() => setQuick(false)}>
          <div className="row">
            <h2>Quick picks</h2>
            <button
              aria-label="Close quick picks"
              onClick={() => setQuick(false)}
            >
              <X size={20} />
            </button>
          </div>
          <p className="note">
            {profile.city} · {diets[currentProfile.diet]} ·{' '}
            {profile.budget
              ? money(profile.budget * 100) + ' max'
              : 'No saved maximum'}
          </p>
          <div className="quickGrid">
            {quickPicks.map(([Icon, label, query]) => (
              <button
                key={label}
                onClick={() => {
                  setQuick(false)
                  send(query)
                }}
              >
                <Icon size={18} />
                {label}
              </button>
            ))}
          </div>
          <button
            className="link"
            onClick={() => {
              setQuick(false)
              setModal(true)
            }}
          >
            <SlidersHorizontal size={16} /> Edit preferences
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
