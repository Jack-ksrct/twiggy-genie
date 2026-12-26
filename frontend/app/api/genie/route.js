import { NextResponse } from 'next/server'
import { createHash, randomBytes } from 'node:crypto'
import { connect, rest } from './client.mjs'
import { runTurn, invoke, refreshDish } from './planner.mjs'

const secure = process.env.COOKIE_SECURE === '1'
const cookie = secure ? '__Host-twiggy_session' : 'twiggy_session'
const guestCookie = secure ? '__Host-twiggy_group' : 'twiggy_group'
const hostActions = new Map([
  ['groupImport', 'import'],
  ['groupSync', 'sync'],
  ['groupRemove', 'remove'],
  ['groupClose', 'close'],
])
const chatRoutes = new Map([
  ['listChats', 'list'],
  ['readChat', 'read'],
  ['appendChat', 'append'],
  ['deleteChat', 'delete'],
])
// Bind each tab to its current cookie without giving JavaScript a bearer token.
const sessionTag = (value) =>
  createHash('sha256')
    .update('twiggy-tab:' + value)
    .digest('base64url')
const options = {
  httpOnly: true,
  sameSite: 'strict',
  secure,
  path: '/',
  maxAge: 43200,
}
function clearCookie(response) {
  response.cookies.set(cookie, '', { ...options, maxAge: 0 })
}
async function account(token) {
  const { sessionExpires, ...me } = await rest(
    '/api/me',
    'GET',
    undefined,
    'Bearer ' + token,
  )
  const sessionSeconds = Math.ceil(sessionExpires - Date.now() / 1000)
  if (!me.email || !(sessionSeconds > 0))
    throw Object.assign(Error('Sign in required'), { status: 401 })
  return { ...me, sessionSeconds, sessionTag: sessionTag(token) }
}
export async function POST(request) {
  const origin = request.headers.get('origin')
  const expected =
    (options.secure ? 'https://' : 'http://') + request.headers.get('host')
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site' ||
    origin !== expected
  )
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (
    !body ||
    typeof body.name !== 'string' ||
    body.args === null ||
    (body.args !== undefined && typeof body.args !== 'object')
  )
    return Response.json({ error: 'Invalid request' }, { status: 400 })
  const { name, args = {} } = body
  if (name === 'guest')
    return Response.json({ error: 'SIGN_IN_REQUIRED' }, { status: 401 })
  const invited =
    name === 'groupBrowse' || name === 'groupEdit' || name === 'groupName'
  const token = !invited && request.cookies.get(cookie)?.value
  const tag = !invited && request.headers.get('x-twiggy-session')
  const opening = name === 'session' && !tag
  if (opening && !token) return Response.json(null)
  if (
    (token &&
      !opening &&
      (name !== 'me' || tag) &&
      tag !== sessionTag(token)) ||
    (!token && tag)
  ) {
    return Response.json({ error: 'SESSION_CHANGED' }, { status: 409 })
  }
  const auth = token ? 'Bearer ' + token : ''
  let client
  try {
    if (invited) {
      // A display name never grants edit rights. Keep the invitation identity
      // separate from the signed-in account, even for a host previewing a link.
      const prior = request.cookies.get(guestCookie)?.value
      const known = /^[A-Za-z0-9_-]{32}$/.test(prior || '')
      if (!known && name === 'groupEdit')
        return Response.json({ error: 'GROUP_CHANGED' }, { status: 409 })
      const participant = known ? prior : randomBytes(24).toString('base64url')
      const path =
        name === 'groupBrowse'
          ? '/api/group/browse'
          : name === 'groupName'
            ? '/api/group/name'
            : '/api/group/edit'
      try {
        const result = await rest(path, 'POST', { ...args, participant }, '')
        const response = NextResponse.json(result, {
          headers: { 'Cache-Control': 'private, no-store' },
        })
        if (!known) response.cookies.set(guestCookie, participant, options)
        return response
      } catch (error) {
        let details = {}
        try {
          const parsed = JSON.parse(error.message)
          details =
            parsed && typeof parsed === 'object'
              ? parsed
              : { error: String(parsed ?? '') }
        } catch {}
        const code = String(details.error || '').match(
          /GROUP_IMPORTED|GROUP_CLOSED|GROUP_NOT_FOUND|GROUP_CHANGED|GROUP_EMPTY|GROUP_FULL|HOST_CHANGED|CITY_MISMATCH|INVALID_LINE|INVALID_NAME|BUDGET_EXCEEDED|QUANTITY_LIMIT|RESTRICTED|UNAVAILABLE|ETA_EXCEEDED/,
        )?.[0]
        const response = NextResponse.json(
          code
            ? { error: code, ...details }
            : { error: 'Request failed. Check your details and try again.' },
          { status: error.status || 400 },
        )
        if (!known) response.cookies.set(guestCookie, participant, options)
        return response
      }
    }
    if (name === 'resetPassword') {
      const { email, code, password } = args
      if (
        typeof email !== 'string' ||
        typeof code !== 'string' ||
        typeof password !== 'string' ||
        email.length > 254 ||
        code.length > 64 ||
        password.length > 256
      )
        return Response.json({ error: 'Invalid request' }, { status: 400 })
      const data = await rest(
        '/api/password/reset',
        'POST',
        { email, code, password },
        '',
      )
      const me = await account(data.token)
      if (token) await rest('/api/logout', 'POST', {}, auth)
      const response = NextResponse.json({
        ...me,
        recoveryCode: data.recoveryCode,
      })
      response.cookies.set(cookie, data.token, {
        ...options,
        maxAge: Math.min(options.maxAge, me.sessionSeconds),
      })
      return response
    }
    if (name === 'signup' || name === 'login') {
      const { keepGuestChats = false, ...fields } = args
      if (typeof keepGuestChats !== 'boolean' || (keepGuestChats && !token))
        return Response.json(
          { error: 'Invalid guest session' },
          { status: 400 },
        )
      const data = await rest(
        '/api/' + name,
        'POST',
        fields,
        keepGuestChats ? auth : '',
      )
      const me = await account(data.token)
      if (token && !keepGuestChats) await rest('/api/logout', 'POST', {}, auth)
      const response = NextResponse.json(
        data.recoveryCode ? { ...me, recoveryCode: data.recoveryCode } : me,
      )
      response.cookies.set(cookie, data.token, {
        ...options,
        maxAge: Math.min(options.maxAge, me.sessionSeconds),
      })
      return response
    }
    if (name === 'logout') {
      if (token) await rest('/api/logout', 'POST', {}, auth)
      const response = NextResponse.json({ ok: true })
      clearCookie(response)
      response.cookies.set(guestCookie, '', { ...options, maxAge: 0 })
      return response
    }
    if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (opening || name === 'me') return Response.json(await account(token))
    if (name === 'checkSession')
      return Response.json(await rest('/api/session', 'GET', undefined, auth))
    const chatRoute = chatRoutes.get(name)
    if (chatRoute)
      return Response.json(
        await rest('/api/chat/' + chatRoute, 'POST', args, auth),
      )
    if (
      [
        'profile',
        'edit',
        'quantity',
        'add_to_cart',
        'turn',
        'refreshDish',
        'preview_order',
        'clearSearch',
        'groupImport',
      ].includes(name) &&
      !Number.isSafeInteger(args.version)
    )
      return Response.json({ error: 'STALE_CART' }, { status: 409 })
    if (name === 'profile')
      return Response.json(await rest('/api/profile', 'PUT', args, auth))
    if (name === 'groupCurrent')
      return Response.json(
        await rest('/api/group/current', 'GET', undefined, auth),
      )
    if (name === 'groupCreate')
      return Response.json(await rest('/api/group/create', 'POST', args, auth))
    if (hostActions.has(name))
      return Response.json(
        await rest(
          '/api/group/host/' + hostActions.get(name),
          'POST',
          args,
          auth,
        ),
      )
    if (name === 'refreshDish')
      return Response.json(await refreshDish(auth, args))
    if (name === 'draft')
      return Response.json(await rest('/api/cart/draft', 'POST', args, auth))
    if (name === 'reset')
      return Response.json(await rest('/api/chat/reset', 'POST', args, auth))
    if (name === 'clearSearch')
      return Response.json(await rest('/api/limits/clear', 'POST', args, auth))
    if (name === 'decline' && typeof args.confirmation_id === 'string')
      return Response.json(await rest('/api/decline', 'POST', args, auth))
    if (name === 'edit')
      return Response.json(await rest('/api/cart', 'PUT', args, auth))
    if (name === 'quantity')
      return Response.json(await rest('/api/cart', 'PATCH', args, auth))
    if (name === 'turn' || name === 'discover') {
      // A matching tab tag isn't authentication. Check the live account before
      // starting a stream, including turns that need no menu or tool calls.
      await rest('/api/session', 'GET', undefined, auth)
      const stream = new ReadableStream({
        async start(controller) {
          const send = (row) =>
            controller.enqueue(
              new TextEncoder().encode(JSON.stringify(row) + '\n'),
            )
          try {
            if (name === 'turn') {
              const result = await runTurn(
                auth,
                args.text,
                send,
                args.version,
                args.subject,
                Array.isArray(args.lastPicks)
                  ? args.lastPicks
                      .slice(0, 8)
                      .filter(
                        (p) =>
                          p &&
                          typeof p.id === 'string' &&
                          p.id.length <= 40 &&
                          typeof p.restaurant_id === 'string' &&
                          p.restaurant_id.length <= 40,
                      )
                      .map((p) => ({
                        id: p.id,
                        restaurant_id: p.restaurant_id,
                      }))
                  : [],
                Array.isArray(args.shownRestaurants)
                  ? args.shownRestaurants
                      .slice(0, 12)
                      .filter(
                        (id) =>
                          typeof id === 'string' &&
                          /^[A-Za-z0-9_-]{1,40}$/.test(id),
                      )
                  : [],
              )
              for (const chunk of result.message.match(/.{1,28}(?:\s|$)/gu) ||
                []) {
                send({ reply: chunk })
              }
              send({ result })
            } else {
              client = await connect(auth, true)
              const { restaurants } = await invoke(client, 'search_restaurants')
              const active = restaurants.filter(
                (r) => !args.restaurant || r.id === args.restaurant,
              )
              send({ count: active.length })
              for (const r of active) {
                const { dishes } = await invoke(client, 'get_menu', {
                  restaurant_id: r.id,
                })
                send({ r, dishes })
              }
            }
          } catch (error) {
            const reason = error.message.match(
              /BUDGET_EXCEEDED|UNAVAILABLE|RESTRICTED|ETA_EXCEEDED|PREVIEW_REQUIRED|STALE_CART|SWITCH_REQUIRED|QUANTITY_LIMIT|Invalid or expired token/i,
            )
            send({
              error:
                reason?.[0] ||
                'Request interrupted. Check your cart before retrying.',
            })
          } finally {
            await client?.close()
            controller.close()
          }
        },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson',
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
        },
      })
    }
    if (name === 'confirm') {
      const approval = await rest('/api/approve', 'POST', args, auth)
      if (approval.second_confirmation) return Response.json(approval)
      client = await connect(auth, true)
      return Response.json(
        await invoke(client, 'place_order', {
          confirmation_id: args.confirmation_id,
          high_value_approved: !!args.extra,
        }),
      )
    }
    if (
      ![
        'view_cart',
        'add_to_cart',
        'preview_order',
        'track_order',
        'cancel_order',
      ].includes(name)
    )
      throw Error('Unsupported action')
    client = await connect(auth, true)
    return Response.json(await invoke(client, name, args))
  } catch (error) {
    if (error.status === 403 && error.message.includes('SIGN_IN_REQUIRED')) {
      // Pre-upgrade guest cookies can import their own history after login.
      // Never return a guest profile, chat, cart or usable web session.
      if (opening) return Response.json({ legacyTag: sessionTag(token) })
      return Response.json({ error: 'SIGN_IN_REQUIRED' }, { status: 401 })
    }
    if (error.status === 401) {
      const signingIn = name === 'login' || name === 'resetPassword'
      const response = NextResponse.json(
        {
          error:
            name === 'resetPassword'
              ? 'Invalid email or recovery code'
              : signingIn
                ? 'Invalid email or password'
                : 'Invalid or expired token',
        },
        { status: 401 },
      )
      if (!signingIn) clearCookie(response)
      return response
    }
    if (error.status === 422 && name === 'resetPassword')
      return Response.json(
        { error: 'Password requirements not met' },
        { status: 422 },
      )
    if (error.status === 429)
      return Response.json(
        { error: 'Please wait a minute before trying again.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      )
    if (
      !error.status &&
      (error.name === 'TimeoutError' ||
        /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|network|socket/i.test(
          error.message,
        ))
    )
      return Response.json(
        {
          error:
            'You appear to be offline. Check your connection and try again.',
        },
        { status: 503 },
      )
    const message = error.message.replaceAll('"', '')
    if (message === 'GUEST_SESSION_CHANGED')
      return Response.json(
        { error: 'Guest session expired. Reload before signing in again.' },
        { status: 409 },
      )
    const safe = message.match(
      /GROUP_IMPORTED|GROUP_CLOSED|GROUP_NOT_FOUND|GROUP_CHANGED|GROUP_EMPTY|GROUP_FULL|HOST_CHANGED|CITY_MISMATCH|INVALID_LINE|INVALID_NAME|ADDRESS_REQUIRED|CHAT_NOT_FOUND|SIGN_IN_REQUIRED|Invalid email or password|Invalid email or recovery code|Password requirements not met|Account already exists|Invalid or expired token|BUDGET_EXCEEDED|PREVIEW_REQUIRED|BILL_CHANGED|UNAVAILABLE|RESTRICTED|TOO_LATE_TO_CANCEL|ETA_EXCEEDED|APPROVAL_REQUIRED|STALE_CART|SWITCH_REQUIRED|QUANTITY_LIMIT|ONE_RESTAURANT_ONLY|Delivery address is required|Supply both lat and lng|Coordinates outside the delivery city|Unknown allergen/i,
    )
    return Response.json(
      {
        error: safe?.[0] || 'Request failed. Check your details and try again.',
      },
      {
        status:
          [404, 409, 422].includes(error.status) &&
          (invited || hostActions.has(name))
            ? error.status
            : 400,
      },
    )
  } finally {
    await client?.close()
  }
}
