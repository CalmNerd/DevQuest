import { NextRequest, NextResponse } from 'next/server'
import { drizzleService } from '@/services/database/drizzle.service'
import { tokenEncryption } from './encryption'
import { getSessionUserId } from './session'

/** The signed-in user for this request, resolved from the server-side session. */
export async function getCurrentUser(request: NextRequest) {
  try {
    const userId = await getSessionUserId(request)
    if (!userId) return null
    return await drizzleService.getUserById(userId)
  } catch (error) {
    console.error('Error getting current user:', error)
    return null
  }
}

/** The signed-in user's own GitHub token (decrypted), or null. Never falls back to another token. */
export async function getUserGitHubToken(request: NextRequest): Promise<string | null> {
  const user = await getCurrentUser(request)
  if (!user?.githubToken) return null
  return tokenEncryption.safeDecryptToken(user.githubToken)
}

export async function isAuthenticated(request: NextRequest): Promise<boolean> {
  return (await getCurrentUser(request)) !== null
}

/**
 * Use at the top of a route handler that needs a signed-in user:
 *   const auth = await requireUser(request); if (auth instanceof NextResponse) return auth
 */
export async function requireUser(request: NextRequest) {
  const user = await getCurrentUser(request)
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  return user
}
