'use client'
import { useState, useEffect } from 'react'
import Home from './Home'
import { Chat } from './Chat'
import { api, openSession } from './agent.mjs'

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
    const deadline = Date.now() + session.sessionSeconds * 1000
    const expire = () => {
      setSession(null)
      window.location.replace('/')
    }
    const timer = setTimeout(expire, session.sessionSeconds * 1000)
    const check = () => {
      if (document.hidden) return
      if (Date.now() >= deadline) return expire()
      api(session.sessionTag, 'checkSession').catch(() => {})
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
