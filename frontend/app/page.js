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
  Soup,
  Clock3,
  Check,
  Terminal,
  LoaderCircle,
  Trash2,
  ShieldCheck,
} from 'lucide-react'
import Genie, { Tiffin } from './Genie'
import {
  cities,
  defaults,
  exclusionClarification,
  diets,
  money,
  line,
  api,
  openSession,
  rank,
  matches,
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

function MealDialog({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      {children}
    </dialog>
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
        done(await call(signup ? 'signup' : 'login', args))
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setWaiting(false)
    }
  }
  return (
    <MealDialog title="Account" close={close}>
      <form onSubmit={submit}>
        <div className="row">
          <h2>
            {email ? 'Your account' : signup ? 'Create account' : 'Sign in'}
          </h2>
          <button type="button" aria-label="Close" onClick={close}>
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
            <button
              className="link"
              type="button"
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

function Profile({ profile, close, save }) {
  const [p, set] = useState(profile)
  return (
    <MealDialog title="Meal preferences" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save(p)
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
                onClick={() =>
                  set({
                    ...p,
                    allergens: p.allergens.includes(a)
                      ? p.allergens.filter((k) => k !== a)
                      : [...p.allergens, a],
                  })
                }
              >
                {p.allergens.includes(a) && <Check size={14} />}
                {a.replace('_', ' ')}
              </button>
            ))}
          </div>
        </fieldset>
        <p className="note">
          Menus may omit allergens. Saving clears this chat and cart, but keeps
          your order history.
        </p>
        <button className="primary">Save preferences</button>
      </form>
    </MealDialog>
  )
}

export default function Page() {
  const [profile, setProfile] = useState(defaults),
    [sessionTag, setSessionTag] = useState(''),
    [cart, setCart] = useState(empty)
  const [messages, setMessages] = useState([]),
    [input, setInput] = useState(''),
    [busy, setBusy] = useState(false)
  const [modal, setModal] = useState(false),
    [drawer, setDrawer] = useState(false),
    [quote, setQuote] = useState(null)
  const [order, setOrder] = useState(null),
    [trace, setTrace] = useState(''),
    [filters, setFilters] = useState({})
  const scroll = useRef(),
    init = useRef(false),
    lock = useRef(false)
  const say = (text, extra = {}) =>
    setMessages((m) => [...m, { text, ...extra }])
  const call = (name, args) => api(sessionTag, name, args)
  async function run(fn) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      const message = e.message
      say(
        /BUDGET/.test(message)
          ? 'That would go over your budget. Try fewer servings or a cheaper dish.'
          : /401|Unauthorized|expired token/.test(message)
            ? 'Your session expired. Start a new chat to reconnect.'
            : /PREVIEW_REQUIRED|BILL_CHANGED/.test(message)
              ? 'That bill expired or changed. Please review the cart again.'
              : /UNAVAILABLE|RESTRICTED/.test(message)
                ? 'That dish is no longer available for your preferences.'
                : 'I couldn’t complete that request. Please try again.',
        { tools: message.slice(0, 150) },
      )
      setDrawer(false)
    } finally {
      setBusy(false)
      lock.current = false
      setTrace('')
    }
  }
  const [email, setEmail] = useState(null),
    [account, setAccount] = useState(false),
    [history, setHistory] = useState([])
  function load(me) {
    setProfile(me.profile)
    setEmail(me.email)
    setSessionTag(me.sessionTag)
    setCart(me.cart)
    setFilters(me.limits)
    setHistory(me.orders)
    setOrder(
      me.orders.find((o) => !['CANCELLED', 'DELIVERED'].includes(o.status)) ||
        null,
    )
    setQuote(null)
    setMessages([])
    setAccount(false)
    setModal(false)
    setInput('')
    setDrawer(false)
  }
  function reset(p) {
    run(async () => {
      if (!sessionTag) return load(await openSession(navigator.locks))
      await call('profile', p)
      load(await call('me'))
    })
  }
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
      .then(load)
      .catch(() => say('Connection failed. Start a new chat to retry.'))
  }, [])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, busy, trace])
  useEffect(() => {
    if (!order || ['DELIVERED', 'CANCELLED'].includes(order.status)) return
    const id = setInterval(
      () =>
        call('track_order', { order_id: order.order_id })
          .then((o) =>
            setOrder((old) =>
              old?.order_id === o.order_id && !old.cancelled ? o : old,
            ),
          )
          .catch(() => {}),
      5000,
    )
    return () => clearInterval(id)
  }, [sessionTag, order?.order_id, order?.status])
  function check(items, f = filters) {
    const subtotal = items.reduce((s, d) => s + d.price * d.quantity * 100, 0)
    if (
      items.length &&
      subtotal + subtotal / 20 + 2000 >
        Math.min(f.cap ?? Infinity, (profile.budget ?? Infinity) * 100)
    )
      throw Error('BUDGET_EXCEEDED')
    if (items.some((d) => !matches(d, f))) throw Error('RESTRICTED')
  }
  async function change(d, q, add = false) {
    const items = cart.items.filter((x) => x.id !== d.id)
    if (q) items.push({ ...d, quantity: q })
    if (items.some((x) => x.restaurant_id !== d.restaurant_id))
      return say(
        'Your cart is with another restaurant. Remove those items first if you’d like to switch.',
      )
    if (q) check(items)
    const c = add
      ? await call('add_to_cart', line(d, d.servings ?? 1))
      : await call(
          'edit',
          items.map((x) => line(x, x.quantity)),
        )
    setQuote(null)
    setCart(c)
    say(
      q
        ? d.name +
            ' × ' +
            q +
            ' in your cart. Your total is ' +
            money(c.total_paise) +
            '.'
        : 'Removed ' + d.name + '.',
      { tools: add ? 'add_to_cart' : 'PUT /api/cart' },
    )
  }
  async function review() {
    setDrawer(false)
    if (!cart.items.length)
      return say('Your cart is empty. What would you like to eat?')
    check(cart.items)
    const q = await call('preview_order')
    if (q.receipt.estimated_minutes > filters.eta)
      return say('This would arrive later than you asked. Try a quicker dish.')
    setQuote(q)
    setCart(q.receipt)
    say('Does this bill look right? Say “yes” to place the demo order.', {
      bill: q.receipt,
      tools: 'preview_order',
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
    setOrder(result)
    setQuote(null)
    setCart(empty)
    setFilters({})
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
        setTrace('get_menu · ' + count + ' of ' + total + ' restaurants')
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
      const c = await call(
        'edit',
        updated.map((x) => line(x, x.quantity)),
      )
      setCart(c)
      setFilters({ ...f, spice: undefined })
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
      const t = text.toLowerCase().replace(/[.!?]+$/, '')
      if (/^(yes|confirm|yes please|place order)$/.test(t)) return confirm()
      if (quote) await call('decline')
      setQuote(null)
      const clarification = exclusionClarification(text)
      if (clarification) return say(clarification)
      if (/^(no|stop|cancel)$/.test(t))
        return say('Okay, I won’t place an order.')
      if (/^(track|track order|where is my order)$/.test(t) && order) {
        const result = await call('track_order', { order_id: order.order_id })
        setOrder(result)
        return say(orderLabels[result.status], { tools: 'track_order' })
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
        const d = messages.findLast((m) => m.picks)?.picks[index]
        if (!d) return say('Which meal would you like me to look up?')
        return change(
          d,
          (cart.items.find((x) => x.id === d.id)?.quantity || 0) +
            (d.servings ?? 1),
          true,
        )
      }
      let response
      await api(sessionTag, 'turn', { text }, (row) => {
        if (row.error) throw Error(row.error)
        if (row.reply)
          setTrace((old) =>
            old.startsWith('Genie · ')
              ? old + row.reply
              : 'Genie · ' + row.reply,
          )
        if (row.progress)
          setTrace(row.progress + (row.count ? ' · ' + row.count : ''))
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
      if (limits) setFilters(limits)
      if (updated) setCart(updated)
      if (tracked) setOrder(tracked)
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
        picks,
        followUp,
        bill: bill?.receipt || (kind === 'view' ? updated : null),
        tools,
      })
    })
  }
  const edit = (d, q) => run(() => change(d, q))
  const count = cart.items.reduce((s, d) => s + d.quantity, 0)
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
      className="prefs"
      disabled={busy || !sessionTag}
      onClick={() => setModal(true)}
    >
      <Leaf size={15} />
      {diets[profile.diet]} <i /> ₹{profile.budget} max{' '}
      {profile.allergens.length > 0 &&
        ' · ' + profile.allergens.length + ' excluded'}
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
          title="Clear chat and cart"
          onClick={() => reset(profile)}
        >
          <Plus size={17} /> <span>New chat</span>
        </button>
        <button
          className="mobile"
          onClick={() => setDrawer(true)}
          aria-label="Cart"
        >
          <ShoppingBag size={21} />
          {count}
        </button>
        <button
          disabled={busy || !sessionTag}
          className="account"
          onClick={() => {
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
            <div className="online">
              <Soup size={18} /> Genie chat
            </div>
            {cityButton}
            {preferences}
          </div>
          <div className="history" aria-live="polite" ref={scroll}>
            {!messages.length && !order ? (
              <div className="welcome">
                <Genie size={128} />
                <h1>
                  What sounds <em>good?</em>
                </h1>
                <p>
                  Tell me what you’re craving. I’ll check menus in{' '}
                  {profile.city}.
                </p>
                <div className="prompts">
                  {prompts.map(([Icon, title, query, color]) => (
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
                {messages.map((m, i) =>
                  m.user ? (
                    <div className="user" key={i}>
                      {m.text}
                    </div>
                  ) : (
                    <article key={i}>
                      <Genie size={40} />
                      <div>
                        {m.tools && (
                          <small className="tool">
                            <Terminal size={14} />
                            {m.tools}
                          </small>
                        )}
                        {m.text}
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
                        {m.picks?.map((d) => (
                          <div className="dish" key={d.id}>
                            <div>
                              <strong>{d.name}</strong>
                              <small>
                                {d.r.name} · ★ {d.rating} · ~
                                {d.estimated_minutes} min
                              </small>
                              <small>
                                {d.veg_type === 'veg'
                                  ? 'Veg'
                                  : d.veg_type === 'egg'
                                    ? 'Egg'
                                    : 'Non-veg'}{' '}
                                · Spice {d.spice_level}/5 ·{' '}
                                {d.allergens.length
                                  ? d.allergens
                                      .map((a) => a.replace('_', ' '))
                                      .join(', ')
                                  : 'No listed allergens'}
                              </small>
                            </div>
                            <button
                              disabled={busy}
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
                      </div>
                    </article>
                  ),
                )}
                {busy && (
                  <small className="tool">
                    <LoaderCircle className="spin" size={16} />
                    {trace || 'Checking…'}
                  </small>
                )}
                {quote && !busy && (
                  <QuoteActions
                    quote={quote}
                    send={send}
                    review={() => run(review)}
                  />
                )}
                {order && (
                  <div className="tracking">
                    <strong>{orderLabels[order.status]}</strong>
                    {order.remaining_minutes > 0 &&
                      ' · ~' + order.remaining_minutes + ' min'}{' '}
                    · {money(order.receipt.total_paise)}
                    {['PLACED', 'ACCEPTED'].includes(order.status) && (
                      <button
                        onClick={() =>
                          run(async () =>
                            setOrder(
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
                )}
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
                placeholder="Try “masala dosa under ₹250”"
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
              {cart.items.map((d) => (
                <div className="item" key={d.id}>
                  <strong>{d.name}</strong>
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
                      {d.quantity}
                      <button
                        disabled={busy}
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
            </div>
          )}
          <footer>
            <Bill cart={cart} />
            <button
              className="primary"
              disabled={!count || busy}
              onClick={() => run(review)}
            >
              Review order <ArrowUpRight size={17} />
            </button>
          </footer>
        </aside>
      </main>
      {account && (
        <Account
          call={call}
          email={email}
          close={() => setAccount(false)}
          done={load}
          history={history}
        />
      )}
      {modal && (
        <Profile profile={profile} close={() => setModal(false)} save={reset} />
      )}
    </>
  )
}

function Bill({ cart, detail }) {
  return (
    <div className="bill">
      {detail && (
        <strong>
          <MapPin size={15} /> {cart.destination} · {cart.city}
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
