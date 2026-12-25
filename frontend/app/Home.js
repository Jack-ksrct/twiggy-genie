import { useState } from 'react'
import { ArrowRight, CheckCircle2, Circle, Eye, EyeOff } from 'lucide-react'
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
  const [rules, setRules] = useState(() => passwordChecks(''))
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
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
      signedIn(me)
    } catch (e) {
      setError(e.message)
      setWaiting(false)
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
                    aria-describedby={signup ? 'password-rules' : undefined}
                    onInput={
                      signup
                        ? (event) => {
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
                {signup && (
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
                <button
                  className="primary"
                  disabled={checking || waiting || (signup && !rules.valid)}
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
        </section>
      </div>
    </div>
  )
}
