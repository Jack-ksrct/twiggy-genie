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
  Sparkles,
  Check,
  RotateCcw,
  Terminal,
  LoaderCircle,
  Trash2,
  ShieldCheck,
} from 'lucide-react'
import Genie from './Genie'
import {
  cities,
  defaults,
  diets,
  money,
  line,
  api,
  parse,
  rank,
  matches,
} from './agent.mjs'

const prompts = [
  [Flame, 'Something spicy', 'Spicy food under ₹300', 'orange'],
  [Timer, 'Quick delivery', 'Food within 30 minutes', 'green'],
  [IndianRupee, 'Budget bites', 'Meals under ₹200', 'blue'],
  [Star, 'Top rated', 'Show me top rated dishes', 'gold'],
]
const empty = { items: [], total_paise: 0 }
function Account({ email, close, done, history }) {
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
        await api('', 'logout')
        done(await api('', 'guest', defaults))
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
        done(await api('', signup ? 'signup' : 'login', args))
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setWaiting(false)
    }
  }
  return (
    <div className="shade">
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
            <label>Recent orders</label>
            {history.length ? (
              history.map((o) => (
                <div key={o.order_id} className="item">
                  {o.receipt.items
                    .map((d) => d.quantity + ' × ' + d.name)
                    .join(', ')}
                  <small>
                    {o.status} · {money(o.receipt.total_paise)}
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
                  Starts with vegetarian preferences and a ₹500 cap. Update them
                  before ordering.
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
    </div>
  )
}

function Profile({ profile, close, save }) {
  const [p, set] = useState(profile)
  return (
    <div className="shade">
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
        <small>ETA uses these coordinates. Defaults are the city centre.</small>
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
        <label>Exclude allergens</label>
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
              {a.replace('_', ' ')}
            </button>
          ))}
        </div>
        <p className="note">
          Menu tags may be incomplete. Saving resets the current chat and cart.
          Order history stays saved.
        </p>
        <button className="primary">Save preferences</button>
      </form>
    </div>
  )
}

export default function Page() {
  const [profile, setProfile] = useState(defaults),
    [token, setToken] = useState(''),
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
  const call = (name, args) => api(token, name, args)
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
          ? 'That exceeds your budget. Try a smaller quantity or a cheaper dish.'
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
    setToken('active')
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
      if (!token) return load(await api('', 'guest', defaults))
      await call('profile', p)
      load(await call('me'))
    })
  }
  useEffect(() => {
    if (init.current) return
    init.current = true
    sessionStorage.removeItem('twiggy')
    call('me')
      .then(load)
      .catch((e) => {
        if (/Unauthorized|expired token/.test(e.message)) reset(defaults)
        else say('Connection failed. Reload to retry.')
      })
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
  }, [token, order?.order_id, order?.status])
  function check(items, f = filters) {
    const subtotal = items.reduce((s, d) => s + d.price * d.quantity * 100, 0)
    if (
      items.length &&
      subtotal + subtotal / 20 + 2000 >
        Math.min(f.cap ?? Infinity, profile.budget * 100)
    )
      throw Error('BUDGET_EXCEEDED')
    if (items.some((d) => !matches(d, f))) throw Error('RESTRICTED')
  }
  async function change(d, q, add = false) {
    const items = cart.items.filter((x) => x.id !== d.id)
    if (q) items.push({ ...d, quantity: q })
    if (items.some((x) => x.restaurant_id !== d.restaurant_id))
      return say('One restaurant per cart. Clear your cart before switching.')
    if (q) check(items)
    const c = add
      ? await call('add_to_cart', line(d, 1))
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
      return say('This delivery would exceed your time limit.')
    setQuote(q)
    setCart(q.receipt)
    say('Review your bill below. Say “yes” to place this simulated order.', {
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
      return say('This bill exceeds ₹2,000. Please confirm a second time.', {
        tools: 'place_order',
      })
    }
    setOrder(result)
    setQuote(null)
    setCart(empty)
    setFilters({})
    say('Your simulated order is placed. I’ll keep the status updated here.', {
      tools: 'place_order',
    })
  }
  async function discover(text, f, swap) {
    const rows = []
    let count = 0,
      total = 0
    await api(
      token,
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
      if (/^(no|stop|cancel)$/.test(t))
        return say('Okay, I won’t place an order.')
      if (/^(track|track order|where is my order)$/.test(t) && order) {
        const result = await call('track_order', { order_id: order.order_id })
        setOrder(result)
        return say(result.status.replaceAll('_', ' '), { tools: 'track_order' })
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
          (cart.items.find((x) => x.id === d.id)?.quantity || 0) + 1,
          true,
        )
      }
      let response
      await api(token, 'turn', { text }, (row) => {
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
        bill: bill?.receipt || (kind === 'view' ? updated : null),
        tools,
      })
    })
  }
  const edit = (d, q) => run(() => change(d, q))
  const count = cart.items.reduce((s, d) => s + d.quantity, 0)
  const preferences = (
    <button
      className="prefs"
      disabled={busy || !token}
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
          <span>
            <Sparkles fill="white" size={22} />
          </span>
          Twiggy <b>Genie</b>
        </div>
        <button
          className="city"
          disabled={busy || !token}
          onClick={() => setModal(true)}
        >
          <MapPin size={17} />
          {profile.city}
          <ChevronDown size={15} />
        </button>
        <div className="grow" />
        <button
          disabled={busy}
          className="new"
          title="Clear chat and cart"
          onClick={() => reset(profile)}
        >
          <Plus size={17} /> New chat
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
          disabled={busy}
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
        <section className="chat">
          <div className="chathead">
            <div className="online">
              <span /> Genie chat
            </div>
            {preferences}
          </div>
          <div className="history" aria-live="polite" ref={scroll}>
            {!messages.length && !order ? (
              <div className="welcome">
                <Genie size={124} />
                <h1>
                  What are you <em>craving?</em>
                </h1>
                <p>Tell me your tastes, budget or delivery time.</p>
                <div className="prompts">
                  {prompts.map(([Icon, title, query, color]) => (
                    <button
                      disabled={!token || busy}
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
                        {m.picks?.map((d) => (
                          <div className="dish" key={d.id}>
                            <div>
                              <strong>{d.name}</strong>
                              <small>
                                {d.r.name} · ★ {d.rating} · ~
                                {d.estimated_minutes} min
                              </small>
                              <small>
                                {d.veg_type} · Spice {d.spice_level}/5 ·{' '}
                                {d.allergens.length
                                  ? d.allergens.join(', ')
                                  : 'No listed allergens'}
                              </small>
                            </div>
                            <button
                              disabled={busy}
                              onClick={() =>
                                run(() =>
                                  change(
                                    d,
                                    (cart.items.find((x) => x.id === d.id)
                                      ?.quantity || 0) + 1,
                                    true,
                                  ),
                                )
                              }
                            >
                              <Plus size={15} />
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
                  <div className="actions">
                    <button onClick={() => send('No')}>Go back</button>
                    <button className="primary" onClick={() => send('Yes')}>
                      {quote.extra ? 'Confirm again' : 'Yes, place order'} ·{' '}
                      {money(cart.total_paise)}
                    </button>
                  </div>
                )}
                {order && (
                  <div className="tracking">
                    <strong>{order.status.replaceAll('_', ' ')}</strong> ·{' '}
                    {order.remaining_minutes} min ·{' '}
                    {money(order.receipt.total_paise)}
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
              <Sparkles size={20} />
              <input
                aria-label="Message Genie"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Genie for anything delicious…"
              />
              <button
                aria-label="Send"
                disabled={!input.trim() || busy || !token}
              >
                <ArrowUp />
              </button>
            </form>
            <small>
              <ShieldCheck size={14} /> Demo orders only · You’ll always review
              the bill first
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
            <button className="mobile" onClick={() => setDrawer(false)}>
              <X />
            </button>
          </div>
          {!count ? (
            <div className="empty">
              <div>
                <ShoppingBag size={46} strokeWidth={1.5} />
                <Sparkles size={22} fill="#bea0fa" />
              </div>
              <h3>Your cart is empty</h3>
              <p>Ask Genie for suggestions and add a dish to get started.</p>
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
          {cart.destination} · {cart.city}
        </strong>
      )}
      {detail &&
        cart.items.map((d) => (
          <div key={d.id}>
            {d.quantity} × {d.name}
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
