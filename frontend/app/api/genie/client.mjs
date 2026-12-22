import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const base = process.env.TWIGGY_API || 'http://127.0.0.1:8000'
export async function rest(path, method, body, authorization) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', authorization },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
  const data = await response.json()
  if (!response.ok) {
    const error = Error(
      data.detail?.reasons?.join(', ') || JSON.stringify(data.detail),
    )
    error.status = response.status
    throw error
  }
  return data
}

export async function connect(authorization, web = false) {
  const client = new Client({ name: 'genie', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', base), {
      requestInit: {
        redirect: 'error',
        headers: {
          authorization,
          ...(web ? { 'x-twiggy-client': 'web' } : {}),
        },
      },
    }),
  )
  return client
}
