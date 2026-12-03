import { NextRequest, NextResponse } from 'next/server'
import { safeReturnPath } from '@/lib/security/return-path'
import {
  OAUTH_COOKIE,
  OAUTH_COOKIE_MAX_AGE,
  OAUTH_SCOPES,
  encodeOAuthCookie,
  newOAuthState,
  type OAuthAccess,
} from '@/lib/security/oauth-state'

/**
 * Starts GitHub sign-in: GET /api/auth/github?returnUrl=/dashboard&access=basic|repo
 *
 * A random state is sent to GitHub and kept in a short-lived HttpOnly cookie together with
 * the (same-origin) return path. The callback only accepts a response whose state matches.
 */
export async function GET(request: NextRequest) {
  const clientId = process.env.GITHUB_CLIENT_ID
  if (!clientId) {
    console.error('GITHUB_CLIENT_ID is not set')
    return NextResponse.redirect(new URL('/?error=missing_env_vars', request.url))
  }

  const returnPath = safeReturnPath(request.nextUrl.searchParams.get('returnUrl'))
  const accessParam = request.nextUrl.searchParams.get('access')
  const access: OAuthAccess = accessParam === 'repo' ? 'repo' : 'basic'
  const state = newOAuthState()

  const callbackUrl =
    process.env.GITHUB_CALLBACK_URL || new URL('/api/auth/github/callback', request.url).toString()

  const githubAuthUrl = new URL('https://github.com/login/oauth/authorize')
  githubAuthUrl.searchParams.set('client_id', clientId)
  githubAuthUrl.searchParams.set('redirect_uri', callbackUrl)
  githubAuthUrl.searchParams.set('scope', OAUTH_SCOPES[access])
  githubAuthUrl.searchParams.set('state', state)
  githubAuthUrl.searchParams.set('allow_signup', 'true')

  const response = NextResponse.redirect(githubAuthUrl.toString())
  response.cookies.set(OAUTH_COOKIE, encodeOAuthCookie(state, returnPath), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth/github',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  })
  return response
}
