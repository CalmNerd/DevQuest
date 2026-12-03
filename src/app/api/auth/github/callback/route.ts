import { NextRequest, NextResponse } from 'next/server'
import { drizzleService } from '@/services/database/drizzle.service'
import { tokenEncryption } from '@/lib/encryption'
import { createSession, setSessionCookie } from '@/lib/session'
import { safeReturnPath } from '@/lib/security/return-path'
import { OAUTH_COOKIE, decodeOAuthCookie, statesMatch } from '@/lib/security/oauth-state'

export async function GET(request: NextRequest) {
  // The OAuth cookie is single-use: clear it on every outcome.
  const fail = (code: string) => {
    const res = NextResponse.redirect(new URL(`/?error=${code}`, request.url))
    res.cookies.set(OAUTH_COOKIE, '', { path: '/api/auth/github', maxAge: 0 })
    return res
  }

  try {
    const url = new URL(request.url)
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    const stored = decodeOAuthCookie(request.cookies.get(OAUTH_COOKIE)?.value)

    // CSRF protection: GitHub must echo back the random state we issued to this browser.
    if (!stored || !statesMatch(stored.state, state)) {
      console.warn('OAuth callback rejected: missing or mismatched state')
      return fail('oauth_state_mismatch')
    }

    if (!code) {
      return fail('oauth_cancelled')
    }

    // Check environment variables
    if (!process.env.GITHUB_CLIENT_ID || !process.env.GITHUB_CLIENT_SECRET) {
      console.error('Missing GitHub OAuth environment variables')
      return fail('missing_env_vars')
    }

    // Exchange code for access token
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
      }),
    })

    if (!tokenResponse.ok) {
      console.error('Failed to exchange code for token:', tokenResponse.statusText)
      return fail('token_exchange_failed')
    }

    const tokenData = await tokenResponse.json()

    if (tokenData.error) {
      console.error('GitHub OAuth error:', tokenData.error)
      return fail('oauth_error')
    }

    if (!tokenData.access_token) {
      console.error('No access token received from GitHub')
      return fail('no_access_token')
    }

    const accessToken = tokenData.access_token

    // Fetch user profile from GitHub
    console.log('Fetching user profile from GitHub...')
    const userResponse = await fetch('https://api.github.com/user', {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'DevQuest',
      },
    })

    if (!userResponse.ok) {
      console.error('Failed to fetch user profile:', userResponse.status, userResponse.statusText)
      return fail('profile_fetch_failed')
    }

    const profile = await userResponse.json()

    // Extract user data from GitHub profile
    const githubId = profile.id.toString()
    const username = profile.login
    const email = profile.email || null
    const name = profile.name || profile.login
    const bio = profile.bio || null
    const profileImageUrl = profile.avatar_url
    const githubUrl = profile.html_url
    const location = profile.location || null
    const blogUrl = profile.blog || null
    const twitterUsername = profile.twitter_username || null

    // Parse GitHub creation date
    let githubCreatedAt: Date | undefined
    if (profile.created_at) {
      githubCreatedAt = new Date(profile.created_at)
    }

    // Encrypt the access token before storing
    console.log('Encrypting access token...')
    const encryptedToken = tokenEncryption.encryptToken(accessToken)

    // Check if user already exists
    console.log('Checking if user exists in database...')
    let existingUser = await drizzleService.getUserByGithubId(githubId)

    let userId: string

    if (existingUser) {
      // Update existing user with new token and data
      console.log(`Updating existing user: ${username}`)
      userId = existingUser.id
      await drizzleService.upsertUser({
        id: existingUser.id,
        githubId,
        username,
        email,
        name,
        bio,
        profileImageUrl,
        githubToken: encryptedToken, // Store encrypted token
        githubUrl,
        blogUrl,
        linkedinUrl: extractLinkedInUrl(blogUrl) || extractLinkedInUrl(bio),
        twitterUsername,
        location,
        githubCreatedAt,
      })
    } else {
      // Create new user
      console.log(`Creating new user: ${username}`)
      userId = `github_${githubId}` // Generate unique ID
      await drizzleService.upsertUser({
        id: userId,
        githubId,
        username,
        email,
        name,
        bio,
        profileImageUrl,
        githubToken: encryptedToken, // Store encrypted token
        githubUrl,
        blogUrl,
        linkedinUrl: extractLinkedInUrl(blogUrl) || extractLinkedInUrl(bio),
        twitterUsername,
        location,
        githubCreatedAt,
      })
    }

    // Issue a server-side session; the cookie carries only an opaque random id.
    const sessionId = await createSession(userId, request)
    const response = NextResponse.redirect(new URL(safeReturnPath(stored.returnPath), request.url))
    setSessionCookie(response, sessionId)
    response.cookies.set(OAUTH_COOKIE, '', { path: '/api/auth/github', maxAge: 0 })
    response.cookies.set('user_id', '', { path: '/', maxAge: 0 })
    return response

  } catch (error) {
    console.error('Error in GitHub OAuth callback:', error)
    return fail('callback_failed')
  }
}

/**
 * Extract LinkedIn URL from text
 */
function extractLinkedInUrl(input?: string | null): string | undefined {
  if (!input) return undefined

  const patterns = [
    /https?:\/\/([\w.-]*\.)?linkedin\.com\/[\w\-/?=&#.%]+/i,
    /linkedin\.com\/in\/[\w\-]+/i
  ]

  for (const pattern of patterns) {
    const match = input.match(pattern)
    if (match) {
      let url = match[0]
      // Ensure it has protocol
      if (!url.startsWith('http')) {
        url = 'https://' + url
      }
      return url
    }
  }

  return undefined
}
