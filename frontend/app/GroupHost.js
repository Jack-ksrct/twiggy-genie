'use client'

import { useEffect, useRef, useState } from 'react'
import { Users, X, Copy, RefreshCw, ArrowUpRight } from 'lucide-react'
import GroupCart, { useGroup } from './GroupCart'

export default function GroupHost(props) {
  return (
    <>
      <button
        type="button"
        className="groupLauncher"
        disabled={props.disabled}
        onClick={() => props.setOpen(true)}
      >
        <Users size={16} /> Group order
      </button>
      {props.open && <HostDialog {...props} />}
    </>
  )
}

function HostDialog({
  call,
  cart,
  open,
  setOpen,
  onImport,
  onStale,
  disabled,
}) {
  const dialog = useRef(null)
  const link = useRef(null)
  const [copy, setCopy] = useState('')
  const [closing, setClosing] = useState(false)
  const { data, error, busy, change, revision, refresh, pendingKey } =
    useGroup(() => call('groupCurrent'))
  useEffect(() => {
    const node = dialog.current
    if (node && !node.open) node.showModal()
    return () => {
      if (node?.open) node.close()
    }
  }, [])
  const url = data ? window.location.origin + '/group/' + data.code : ''
  const waiting = busy || disabled
  const foreign = typeof open === 'string' && data?.code !== open
  const act = (name, extra, success, key = null) =>
    change(
      () =>
        call(name, {
          version: cart.version,
          ...(data ? { code: data.code, revision: revision() } : {}),
          ...extra,
        }),
      success,
      onStale,
      key,
    )
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(url)
      setCopy('Link copied')
    } catch {
      link.current.select()
      setCopy('Select and copy the link above.')
    }
  }
  return (
    <dialog
      className="groupDialog"
      ref={dialog}
      aria-labelledby="groupTitle"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) setOpen(false)
      }}
    >
      <div className="groupRow">
        <h2 id="groupTitle">Group order</h2>
        <button
          disabled={busy}
          aria-label="Close group panel"
          onClick={() => setOpen(false)}
        >
          <X />
        </button>
      </div>
      {error && (
        <div role="alert" className="groupWarning">
          {error}{' '}
          <button
            disabled={waiting}
            className="groupText"
            onClick={() => refresh()}
          >
            Refresh
          </button>
        </div>
      )}
      {data === undefined ? (
        !error && <p>Checking your invitations…</p>
      ) : foreign ? (
        <>
          <p>Use the guest menu to add your own picks to this invitation.</p>
          <a
            className="groupPrimary"
            href={'/group/' + open}
            target="_blank"
            rel="noreferrer"
          >
            Open invitation <ArrowUpRight size={16} />
          </a>
        </>
      ) : !data ? (
        <>
          <p>
            Invite friends to choose dishes in {cart.city}. Anyone with the link
            can see dish names, guest names and quantities, including what’s
            already in your cart.
          </p>
          <p>
            Your food preferences and spending limits apply. Only you can bring
            picks into your cart and confirm the order.
          </p>
          <button
            className="groupPrimary"
            disabled={waiting}
            onClick={() => act('groupCreate')}
          >
            Create 6-hour link
          </button>
        </>
      ) : (
        <>
          <div className="groupMeta">
            {data.city} · Link expires{' '}
            {new Date(data.expires_at).toLocaleTimeString('en-IN', {
              hour: 'numeric',
              minute: '2-digit',
              timeZone: 'Asia/Kolkata',
            })}{' '}
            IST
          </div>
          <div className="groupLinkRow">
            <input
              ref={link}
              aria-label="Group invitation link"
              readOnly
              onFocus={(e) => e.target.select()}
              value={url}
            />
            <button className="groupPrimary" onClick={copyInvite}>
              <Copy size={15} /> Copy link
            </button>
          </div>
          <div className="groupRow">
            <a
              className="groupText"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              Open guest menu <ArrowUpRight size={15} />
            </a>
            <button
              className="groupText"
              disabled={waiting}
              onClick={() => refresh()}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
          <div role="status">{copy}</div>
          <p>
            Share privately. Friends can edit only their own picks. Only you can
            update the shared list from your cart or import picks.
          </p>
          {data.changed ? (
            <div className="groupWarning">
              Your cart or preferences changed. Update the list before importing.{' '}
              <button
                type="button"
                className="groupPrimary"
                disabled={waiting}
                onClick={() => act('groupSync')}
              >
                Update the list
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="groupText"
              disabled={waiting}
              onClick={() => act('groupSync')}
            >
              Update the list
            </button>
          )}
          <GroupCart
            data={data}
            remove={(line_id) =>
              act('groupRemove', { line_id }, undefined, 'line:' + line_id)
            }
            busy={waiting}
            pendingKey={pendingKey}
          />
          <p>
            Import adds your friends’ picks once and closes this link. You’ll
            review the full bill before ordering.
          </p>
          <button
            className="groupPrimary"
            disabled={
              waiting ||
              data.changed ||
              !data.items.some((i) => i.id) ||
              data.items.some((i) => !i.available)
            }
            onClick={() =>
              act('groupImport', {}, (result) => {
                setOpen(false)
                onImport(result)
              })
            }
          >
            Import picks into cart
          </button>
          {closing ? (
            <div className="groupRow">
              <button
                className="groupText"
                disabled={waiting}
                onClick={() => setClosing(false)}
              >
                Keep link
              </button>
              <button
                className="groupDanger"
                disabled={waiting}
                onClick={() => act('groupClose', {}, () => setOpen(false))}
              >
                Discard picks and close link
              </button>
            </div>
          ) : (
            <button
              className="groupDanger"
              disabled={waiting}
              onClick={() => setClosing(true)}
            >
              End invitation
            </button>
          )}
        </>
      )}
    </dialog>
  )
}
