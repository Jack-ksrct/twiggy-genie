import { useEffect, useState } from 'react'
import { MessageCircle, Plus, Search, Trash2, X } from 'lucide-react'
import Genie from './Genie'
import { api } from './agent.mjs'

const date = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export default function ChatSidebar({
  email,
  tag,
  current,
  close,
  signIn,
  newChat,
  open,
  removed,
}) {
  const [threads, setThreads] = useState([])
  const [before, setBefore] = useState(null)
  const [waiting, setWaiting] = useState(true)
  const [query, setQuery] = useState('')
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let ignore = false
    setWaiting(true)
    setDeleting(null)
    setError('')
    setBefore(null)
    setThreads([])
    const timer = setTimeout(
      () =>
        api(tag, 'listChats', { query })
          .then((result) => {
            if (ignore) return
            setThreads(result.threads)
            setBefore(result.before)
          })
          .catch(() => {
            if (!ignore) setError('Couldn’t load your chat history.')
          })
          .finally(() => {
            if (!ignore) setWaiting(false)
          }),
      query ? 250 : 0,
    )
    return () => {
      ignore = true
      clearTimeout(timer)
    }
  }, [query, tag, reload])

  async function action(fn) {
    setUpdating(true)
    setWaiting(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(
        e.message === 'CHAT_NOT_FOUND'
          ? 'That chat is no longer available.'
          : 'Couldn’t update chat history. Please try again.',
      )
    } finally {
      setUpdating(false)
      setWaiting(false)
    }
  }

  function more() {
    action(async () => {
      const next = await api(tag, 'listChats', { before, query })
      setThreads((list) => [...list, ...next.threads])
      setBefore(next.before)
    })
  }

  function remove(id) {
    action(async () => {
      await api(tag, 'deleteChat', { id })
      removed(id)
      setDeleting(null)
      setThreads((list) => list.filter((t) => t.id !== id))
    })
  }

  return (
    <>
      <div className="row sidebarTitle">
        <Genie size={38} />
        <h2>Chat history</h2>
        <button onClick={close} aria-label="Close chat history">
          <X size={20} />
        </button>
      </div>
      <button className="newThread" disabled={waiting} onClick={newChat}>
        <Plus size={18} /> New chat
      </button>
      <label className="historySearch">
        <Search size={17} />
        <input
          type="search"
          placeholder="Search chats and dishes"
          aria-label="Search chats and dishes"
          maxLength={100}
          disabled={updating}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="threadList" aria-busy={waiting}>
        {threads.length > 0 && (
          <small className="recentLabel">
            {query.trim() ? 'Matching chats' : 'Recent chats'}
          </small>
        )}
        {threads.map((t) => (
          <div
            key={t.id}
            className={'threadRow' + (current === t.id ? ' current' : '')}
          >
            {deleting === t.id ? (
              <div className="removeThread">
                <strong>Delete this chat?</strong>
                <small>
                  Your cart and orders will stay. This can’t be undone.
                </small>
                <button disabled={waiting} onClick={() => setDeleting(null)}>
                  Keep
                </button>
                <button disabled={waiting} onClick={() => remove(t.id)}>
                  Delete chat
                </button>
              </div>
            ) : (
              <>
                <button
                  className="threadOpen"
                  disabled={waiting}
                  aria-current={current === t.id || undefined}
                  onClick={() => action(() => open(t.id))}
                >
                  <MessageCircle size={17} />
                  <span>
                    <strong>{t.title}</strong>
                    <small>{date.format(new Date(t.updated))}</small>
                  </span>
                </button>
                <button
                  className="threadDelete"
                  disabled={waiting}
                  aria-label={'Delete chat ' + t.title}
                  onClick={() => setDeleting(t.id)}
                >
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </div>
        ))}
        {before && (
          <button className="link" disabled={waiting} onClick={more}>
            More chats
          </button>
        )}
        {waiting && <p role="status">Loading…</p>}
        {error && (
          <div role="alert">
            {error}{' '}
            <button className="link" onClick={() => setReload((n) => n + 1)}>
              Reload
            </button>
          </div>
        )}
        {!threads.length && !before && !waiting && !error && (
          <div className="chatEmpty">
            <MessageCircle size={28} />
            <h3>{query.trim() ? 'No matching chats' : 'No chats yet'}</h3>
            <p>
              {query.trim()
                ? 'Try a different dish or keyword.'
                : 'Ask Genie about a meal and your conversation will appear here.'}
            </p>
          </div>
        )}
      </div>
      {email ? (
        <small className="sidebarFoot">
          Signed in as <strong>{email}</strong>
          Opening a chat keeps your current cart and preferences.
        </small>
      ) : (
        <div className="sidebarFoot">
          <small>
            Guest chats last until this session ends (up to 12 hours). Sign in
            and choose to keep them across devices.
          </small>
          <button className="link" disabled={updating} onClick={signIn}>
            Sign in
          </button>
        </div>
      )}
    </>
  )
}
