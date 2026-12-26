import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'

const secure = process.env.COOKIE_SECURE === '1'
const cookie = secure ? '__Host-twiggy_session' : 'twiggy_session'
const base = process.env.TWIGGY_API || 'http://127.0.0.1:8000'
const sessionTag = (value) =>
  createHash('sha256').update('twiggy-tab:' + value).digest('base64url')

export async function GET(request) {
  const origin = request.headers.get('origin')
  const expected = (secure ? 'https://' : 'http://') + request.headers.get('host')
  // EventSource may not send Origin; same-site cookie + host check is still enforced.
  if (origin !== null && origin !== expected) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (!request.headers.get('host')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const token = request.cookies.get(cookie)?.value
  const tag = request.nextUrl.searchParams.get('tag')
  if (!token || !tag || tag !== sessionTag(token)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const upstream = await fetch(base + '/api/orders/stream', {
    headers: { authorization: 'Bearer ' + token, accept: 'text/event-stream' },
    cache: 'no-store',
    signal: request.signal,
  })
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: 'Unavailable' }, { status: 502 })
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'private, no-store',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    },
  })
}
