import crypto from 'crypto'

export const OAUTH_COOKIE = 'dq_oauth'
export const OAUTH_COOKIE_MAX_AGE = 10 * 60

/** Scopes a sign-in may request. The client picks a level, never a raw scope string. */
export const OAUTH_SCOPES = {
  basic: 'read:user user:email',
  repo: 'read:user user:email repo',
} as const
export type OAuthAccess = keyof typeof OAUTH_SCOPES

export function newOAuthState(): string {
  return crypto.randomBytes(32).toString('base64url')
}

/** Cookie value: `<state>.<base64url(return path)>`. The state is random; the path is re-validated on use. */
export function encodeOAuthCookie(state: string, returnPath: string): string {
  return `${state}.${Buffer.from(returnPath, 'utf8').toString('base64url')}`
}

export function decodeOAuthCookie(value: string | undefined): { state: string; returnPath: string } | null {
  if (!value) return null
  const dot = value.indexOf('.')
  if (dot <= 0) return null
  const state = value.slice(0, dot)
  try {
    const returnPath = Buffer.from(value.slice(dot + 1), 'base64url').toString('utf8')
    return { state, returnPath }
  } catch {
    return null
  }
}

/** Constant-time comparison of the state echoed by GitHub with the one in our cookie. */
export function statesMatch(expected: string, received: string | null): boolean {
  if (!received) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(received)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
