import { NextResponse } from 'next/server'
import { connect, rest } from './client.mjs'
import { runTurn, invoke } from './planner.mjs'

const cookie = 'twiggy_session'
const options = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.COOKIE_SECURE === '1',
  path: '/',
  maxAge: 43200,
}
export async function POST(request) {
  const origin = request.headers.get('origin')
  const expected =
    (options.secure ? 'https://' : 'http://') + request.headers.get('host')
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json' ||
    request.headers.get('sec-fetch-site') === 'cross-site' ||
    (origin && origin !== expected)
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
  const token = request.cookies.get(cookie)?.value
  const auth = token ? 'Bearer ' + token : ''
  let client
  try {
    if (['signup', 'login', 'guest'].includes(name)) {
      const path = name === 'guest' ? 'eval/token' : name
      const data = await rest('/api/' + path, 'POST', args, '')
      const me = await rest('/api/me', 'GET', undefined, 'Bearer ' + data.token)
      if (token) await rest('/api/logout', 'POST', {}, auth)
      const response = NextResponse.json(me)
      response.cookies.set(cookie, data.token, options)
      return response
    }
    if (name === 'logout') {
      if (token) await rest('/api/logout', 'POST', {}, auth)
      const response = NextResponse.json({ ok: true })
      response.cookies.delete(cookie)
      return response
    }
    if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (name === 'me')
      return Response.json(await rest('/api/me', 'GET', undefined, auth))
    if (name === 'profile')
      return Response.json(await rest('/api/profile', 'PUT', args, auth))
    if (name === 'decline')
      return Response.json(await rest('/api/decline', 'POST', {}, auth))
    if (name === 'edit')
      return Response.json(await rest('/api/cart', 'PUT', args, auth))
    if (name === 'turn' || name === 'discover') {
      const stream = new ReadableStream({
        async start(controller) {
          const send = (row) =>
            controller.enqueue(
              new TextEncoder().encode(JSON.stringify(row) + '\n'),
            )
          try {
            if (name === 'turn') {
              const result = await runTurn(auth, args.text, send)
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
              /BUDGET_EXCEEDED|UNAVAILABLE|RESTRICTED|ETA_EXCEEDED|PREVIEW_REQUIRED|Invalid or expired token/i,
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
    if (error.status === 401) {
      const signingIn = name === 'login'
      const response = NextResponse.json(
        {
          error: signingIn
            ? 'Invalid email or password'
            : 'Invalid or expired token',
        },
        { status: 401 },
      )
      if (!signingIn) response.cookies.delete(cookie)
      return response
    }
    if (error.status === 429)
      return Response.json(
        { error: 'Please wait a minute before trying again.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      )
    const message = error.message.replaceAll('"', '')
    const safe = message.match(
      /Invalid email or password|Account already exists|Invalid or expired token|BUDGET_EXCEEDED|PREVIEW_REQUIRED|BILL_CHANGED|UNAVAILABLE|RESTRICTED|TOO_LATE_TO_CANCEL|ETA_EXCEEDED|APPROVAL_REQUIRED/i,
    )
    return Response.json(
      {
        error: safe?.[0] || 'Request failed. Check your details and try again.',
      },
      { status: 400 },
    )
  } finally {
    await client?.close()
  }
}
