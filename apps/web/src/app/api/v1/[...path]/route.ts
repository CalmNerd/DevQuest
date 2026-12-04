import { NextRequest } from 'next/server'

/**
 * Proxies /api/v1/* to the backend API so the browser only ever talks to this origin:
 * the session cookie stays first-party and no CORS is needed. The web app holds no
 * database access and no GitHub tokens; the session id is opaque to it.
 *
 * When PROXY_SECRET is set it is added to every forwarded request, and the API rejects
 * browser traffic that didn't come through here. The client IP is forwarded for rate limits.
 */
export const dynamic = 'force-dynamic'

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'host', 'content-length'])

async function proxy(request: NextRequest, { params }: { params: { path: string[] } }) {
  const apiOrigin = process.env.API_ORIGIN
  if (!apiOrigin) {
    return Response.json({ error: { code: 'internal', message: 'API_ORIGIN is not configured' } }, { status: 500 })
  }

  const target = new URL(`/v1/${params.path.map(encodeURIComponent).join('/')}`, apiOrigin)
  target.search = request.nextUrl.search

  const headers = new Headers()
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase()) && key.toLowerCase() !== 'x-dq-proxy-secret') headers.set(key, value)
  })
  const ip = request.ip ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (ip) headers.set('x-forwarded-for', ip)
  if (!headers.has('x-request-id')) headers.set('x-request-id', crypto.randomUUID())
  if (process.env.PROXY_SECRET) headers.set('x-dq-proxy-secret', process.env.PROXY_SECRET)

  const hasBody = !['GET', 'HEAD'].includes(request.method)
  const upstream = await fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: 'manual',
    cache: 'no-store',
    // Closing the browser tab ends long-lived responses (duel event streams) upstream too.
    signal: request.signal,
  })

  const out = new Headers()
  upstream.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase()) && key.toLowerCase() !== 'set-cookie' && key.toLowerCase() !== 'content-encoding') out.set(key, value)
  })
  for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie)
  return new Response(upstream.body, { status: upstream.status, headers: out })
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE }
