import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Circle, Eye, EyeOff, X } from 'lucide-react'
import { passwordChecks } from './password.mjs'
import Genie from './Genie'
import { api, cities, defaults, diets } from './agent.mjs'
import './home.css'

function WelcomeArt() {
  return (
    <div className="welcomeArt" aria-hidden="true">
      <svg
        viewBox="0 0 420 245"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <ellipse cx="210" cy="125" rx="142" ry="110" fill="#ffe8c2" />
        <ellipse
          cx="210"
          cy="125"
          rx="165"
          ry="93"
          transform="rotate(-20 210 125)"
          stroke="#daaa7f"
          strokeDasharray="3 8"
          strokeWidth="1.5"
        />
        <g stroke="#5e3820" strokeWidth="3">
          <path
            d="M70 100Q46 114 18 99Q48 99 54 75Q62 61 75 73Q85 82 70 100Z"
            fill="#ef613e"
          />
          <path
            d="M59 70Q64 60 75 68Q79 56 90 55Q81 60 80 73Q84 78 78 86L74 76L66 78L68 72Z"
            fill="#83b674"
          />
          <path d="M55 88L61 80" stroke="#ffc4a1" strokeWidth="4" />
          <path d="M330 172L395 144A36 36 0 0 1 330 172Z" fill="#f4ad22" />
          <path
            d="M337 170L388 148A28 28 0 0 1 337 170Z"
            fill="#ffdb6d"
            stroke="#fff4c4"
          />
          <path
            d="M362 160L353 184M362 160L372 182M362 160L388 169"
            stroke="#fff4c4"
          />
          <path
            d="M103 205Q69 205 65 176Q98 167 103 205ZM103 205Q91 179 110 166Q127 185 103 205Z"
            fill="#84ae69"
          />
          <path d="M82 187L108 210M107 184L103 203" />
          <path d="M337 60Q339 27 371 28Q367 62 337 60Z" fill="#84ae69" />
          <path d="M332 65L354 45" />
        </g>
        <path
          d="M116 33v15m-7-8h14M373 102v14m-7-7h14M287 213v12m-6-6h12M40 146v9m-5-5h10"
          stroke="#cb5a2a"
          strokeWidth="3"
        />
      </svg>
      <Genie size="100%" />
    </div>
  )
}

export default function Home({ checking, failed, legacyTag, signedIn }) {
  const [signup, setSignup] = useState(false)
  const [visible, setVisible] = useState(false)
  const [typed, setTyped] = useState(false)
  const [rules, setRules] = useState(() => passwordChecks(''))
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [pending, setPending] = useState(null)
  const [recovery, setRecovery] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const [resetTyped, setResetTyped] = useState(false)
  const [resetRules, setResetRules] = useState(() => passwordChecks(''))
  const [resetError, setResetError] = useState('')
  const [resetWaiting, setResetWaiting] = useState(false)
  const [resetCode, setResetCode] = useState('')
  const [pendingReset, setPendingReset] = useState(null)
  const dialog = useRef(null)
  useEffect(() => {
    if (!resetOpen) return
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [resetOpen])
  async function submit(event) {
    event.preventDefault()
    if (waiting || checking) return
    const form = new FormData(event.currentTarget)
    const args = {
      email: form.get('email').trim(),
      password: form.get('password'),
      keepGuestChats: form.has('keepGuestChats'),
    }
    if (signup && !passwordChecks(args.password).valid) {
      setTyped(true)
      setRules(passwordChecks(args.password))
      setError('Meet all five password requirements to continue.')
      return
    }
    if (signup)
      args.profile = {
        ...defaults,
        city: form.get('city'),
        diet: form.get('diet'),
        address: form.get('address').trim() || 'City centre',
      }
    setError('')
    setWaiting(true)
    try {
      const me = await api(legacyTag || '', signup ? 'signup' : 'login', args)
      if (!me.email || !me.sessionTag || !(me.sessionSeconds > 0))
        throw Error('Unable to open your account. Please reload and try again.')
      if (me.recoveryCode) {
        setPending(me)
        setRecovery(me.recoveryCode)
        setWaiting(false)
      } else signedIn(me)
    } catch (e) {
      setError(e.message)
      setWaiting(false)
    }
  }
  async function resetSubmit(event) {
    event.preventDefault()
    if (resetWaiting || checking) return
    const form = new FormData(event.currentTarget)
    const password = form.get('password')
    const args = {
      email: form.get('email').trim(),
      code: form.get('code').trim(),
      password,
    }
    if (!passwordChecks(password).valid) {
      setResetTyped(true)
      setResetRules(passwordChecks(password))
      setResetError('Meet all five password requirements to continue.')
      return
    }
    setResetError('')
    setResetWaiting(true)
    try {
      const me = await api('', 'resetPassword', args)
      if (!me.email || !me.sessionTag || !(me.sessionSeconds > 0))
        throw Error('Unable to open your account. Please try again.')
      setPendingReset(me)
      setResetCode(me.recoveryCode || '')
      setResetWaiting(false)
    } catch (e) {
      setResetError(e.message)
      setResetWaiting(false)
    }
  }
  return (
    <div className="home">
      <div className="homeBar">
        <div className="brand">
          <Genie size={44} />
          Twiggy <b>Genie</b>
        </div>
      </div>
      <div className="homeGrid" role="main">
        <div className="homeIntro">
          <WelcomeArt />
          <h1>
            What are you <br />
            <em>craving today?</em>
          </h1>
          <p>
            Tell Genie what you like and how much you want to spend. Find dishes
            nearby and review one bill across restaurants.
          </p>
        </div>
        <section className="homeCard" aria-labelledby="auth-title">
          {failed ? (
            <>
              <h2 id="auth-title">Can’t connect to Genie</h2>
              <p role="alert">
                We couldn’t check your sign-in. Please try again.
              </p>
              <button
                className="primary"
                onClick={() => window.location.reload()}
              >
                Try again
              </button>
            </>
          ) : (
            <>
              <h2 id="auth-title">
                {signup ? 'Create your account' : 'Sign in to Genie'}
              </h2>
              <p>
                {signup
                  ? 'Get started with your meal preferences.'
                  : 'Access your chats, saved preferences and orders.'}
              </p>
              <form method="post" onSubmit={submit} aria-busy={waiting}>
                <label>
                  Email
                  <input
                    type="email"
                    name="email"
                    autoComplete="username"
                    maxLength={254}
                    placeholder="you@example.com"
                    required
                  />
                </label>
                <label htmlFor="home-password">Password</label>
                <div className="passwordField">
                  <input
                    key={signup ? 'new' : 'current'}
                    id="home-password"
                    name="password"
                    type={visible ? 'text' : 'password'}
                    autoComplete={signup ? 'new-password' : 'current-password'}
                    minLength={8}
                    maxLength={256}
                    aria-describedby={
                      signup && typed ? 'password-rules' : undefined
                    }
                    onInput={
                      signup
                        ? (event) => {
                            setTyped(true)
                            setRules(passwordChecks(event.currentTarget.value))
                            setError('')
                          }
                        : undefined
                    }
                    required
                    placeholder={
                      signup ? 'At least 8 characters' : 'Enter your password'
                    }
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    aria-controls="home-password"
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
                {signup && typed && (
                  <>
                    <div id="password-rules" className="passwordRules">
                      <div role="status" aria-atomic="true">
                        Password strength{' '}
                        <strong data-level={rules.strength}>
                          {rules.strength}
                        </strong>
                      </div>
                      <ul>
                        {rules.checks.map(([label, met]) => {
                          const Icon = met ? CheckCircle2 : Circle
                          return (
                            <li key={label} className={met ? 'met' : ''}>
                              <Icon size={14} aria-hidden="true" />
                              <span className="ruleStatus">
                                {met ? 'Met' : 'Missing'}{' '}
                              </span>
                              {label}
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                    <div className="homePair">
                      <label>
                        City
                        <select name="city" defaultValue={defaults.city}>
                          {Object.keys(cities).map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Food preference
                        <select name="diet" defaultValue={defaults.diet}>
                          {Object.entries(diets).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label>
                      Delivery label <span>(optional)</span>
                      <input
                        name="address"
                        placeholder="City centre"
                        maxLength={220}
                        autoComplete="off"
                      />
                    </label>
                    <small>
                      Use a nickname like “Home”. You can set allergens and
                      change the ₹500 limit in chat.
                    </small>
                  </>
                )}
                {legacyTag && (
                  <label className="keepGuest">
                    <input
                      type="checkbox"
                      name="keepGuestChats"
                      disabled={waiting}
                    />
                    Save this browser’s previous guest chats to my account
                  </label>
                )}
                {error && <p role="alert">{error}</p>}
                {!signup && (
                  <button
                    type="button"
                    className="link"
                    disabled={waiting}
                    onClick={() => {
                      setResetError('')
                      setResetCode('')
                      setResetTyped(false)
                      setResetRules(passwordChecks(''))
                      setResetOpen(true)
                    }}
                  >
                    Forgot password?
                  </button>
                )}
                <button
                  className="primary"
                  disabled={
                    checking || waiting || (signup && typed && !rules.valid)
                  }
                >
                  {checking
                    ? 'Checking session…'
                    : waiting
                      ? 'Please wait…'
                      : signup
                        ? 'Create account'
                        : 'Sign in'}
                  {!checking && !waiting && (
                    <ArrowRight size={18} aria-hidden="true" />
                  )}
                </button>
              </form>
              <div className="homeSwitch">
                {signup ? 'Already registered?' : 'New to Twiggy?'}{' '}
                <button
                  type="button"
                  disabled={waiting}
                  onClick={() => {
                    setSignup(!signup)
                    setTyped(false)
                    setRules(passwordChecks(''))
                    setVisible(false)
                    setError('')
                  }}
                >
                  {signup ? 'Sign in' : 'Create account'}
                </button>
              </div>
            </>
          )}
          {recovery && pending && (
            <div className="recoveryNotice" role="status">
              <h3>Save your recovery code</h3>
              <p>
                Use this code with “Forgot password?” if you ever forget your
                password. It is shown only once and replaces your previous code.
              </p>
              <code className="recoveryCode">{recovery}</code>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const me = pending
                  setRecovery('')
                  setPending(null)
                  signedIn(me)
                }}
              >
                I saved this code
              </button>
            </div>
          )}
        </section>
        {resetOpen && (
          <dialog
            className="recoveryDialog"
            ref={dialog}
            aria-labelledby="resetTitle"
            onCancel={(e) => {
              e.preventDefault()
              if (!resetWaiting) setResetOpen(false)
            }}
          >
            <div className="row">
              <h2 id="resetTitle">Reset your password</h2>
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                aria-label="Close"
              >
                <X />
              </button>
            </div>
            {resetCode ? (
              <>
                <p>
                  Your password was changed and other sessions were signed out.
                  Save your new recovery code; it replaces the old one.
                </p>
                <code className="recoveryCode">{resetCode}</code>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    const me = pendingReset
                    setResetOpen(false)
                    setResetCode('')
                    setPendingReset(null)
                    signedIn(me)
                  }}
                >
                  Continue to Genie
                </button>
              </>
            ) : (
              <>
                <p>
                  Enter your email, the one-time recovery code from sign-up or
                  your last reset, and a new password.
                </p>
                <form onSubmit={resetSubmit} aria-busy={resetWaiting}>
                  <label>
                    Email
                    <input
                      type="email"
                      name="email"
                      autoComplete="username"
                      maxLength={254}
                      required
                    />
                  </label>
                  <label>
                    Recovery code
                    <input
                      name="code"
                      autoComplete="off"
                      placeholder="XXXX-XXXX-XXXX-XXXX"
                      minLength={12}
                      maxLength={64}
                      required
                    />
                  </label>
                  <label>
                    New password
                    <input
                      type="password"
                      name="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={256}
                      onInput={(event) => {
                        setResetTyped(true)
                        setResetRules(passwordChecks(event.currentTarget.value))
                        setResetError('')
                      }}
                      required
                    />
                  </label>
                  {resetTyped && (
                    <div className="passwordRules" role="status" aria-atomic="true">
                      <div>
                        Password strength{' '}
                        <strong data-level={resetRules.strength}>
                          {resetRules.strength}
                        </strong>
                      </div>
                      <ul>
                        {resetRules.checks.map(([label, met]) => {
                          const Icon = met ? CheckCircle2 : Circle
                          return (
                            <li key={label} className={met ? 'met' : ''}>
                              <Icon size={14} aria-hidden="true" />
                              <span className="ruleStatus">
                                {met ? 'Met' : 'Missing'}{' '}
                              </span>
                              {label}
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )}
                  {resetError && <p role="alert">{resetError}</p>}
                  <button
                    type="submit"
                    className="primary"
                    disabled={
                      checking ||
                      resetWaiting ||
                      (resetTyped && !resetRules.valid)
                    }
                  >
                    {resetWaiting ? 'Please wait…' : 'Change password'}
                  </button>
                </form>
              </>
            )}
          </dialog>
        )}
      </div>
    </div>
  )
}
