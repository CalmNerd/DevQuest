import 'server-only'
import { cookies, headers } from 'next/headers'
import { createApiClient } from '@devquest/api-client'

/**
 * Typed API client for server components: calls API_ORIGIN server-to-server and passes
 * the session id from the incoming cookie as `Authorization: Session <id>`.
 */
export function serverApi(next?: { revalidate?: number | false; tags?: string[] }) {
  const name = process.env.NODE_ENV === 'production' ? '__Host-dq_session' : 'dq_session'
  const sessionId = cookies().get(name)?.value
  const h = headers()
  const requestId = h.get('x-request-id') ?? undefined
  // The browser's IP, so per-visitor rate limits (public profile lookups, searches) apply to them, not to this server.
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || undefined
  const extra: Record<string, string> = {}
  if (requestId) extra['x-request-id'] = requestId
  if (ip) extra['x-forwarded-for'] = ip
  if (process.env.PROXY_SECRET) extra['x-dq-proxy-secret'] = process.env.PROXY_SECRET
  return createApiClient({
    baseUrl: process.env.API_ORIGIN ?? 'http://localhost:4000',
    prefix: '/v1',
    sessionId,
    headers: extra,
    next: next ?? { revalidate: 0 },
  })
}

/** Anonymous client for public, cacheable reads (cards, public profiles, leaderboards). */
export function publicApi(next: { revalidate?: number | false; tags?: string[] } = { revalidate: 300 }) {
  const extra: Record<string, string> = {}
  if (process.env.PROXY_SECRET) extra['x-dq-proxy-secret'] = process.env.PROXY_SECRET
  return createApiClient({ baseUrl: process.env.API_ORIGIN ?? 'http://localhost:4000', prefix: '/v1', headers: extra, next })
}
