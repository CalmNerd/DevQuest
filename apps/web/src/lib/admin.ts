import { NextRequest, NextResponse } from 'next/server'
import type { User } from '@/lib/schema'
import { getCurrentUser } from '@/lib/auth-utils'

/**
 * Admin access is a property of the signed-in GitHub account, not a shared key.
 * ADMIN_GITHUB_IDS is a comma-separated list of numeric GitHub user ids.
 */
export function adminGithubIds(): Set<string> {
  return new Set(
    (process.env.ADMIN_GITHUB_IDS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s)),
  )
}

export function isAdminUser(user: Pick<User, 'githubId'> | null | undefined): boolean {
  if (!user?.githubId) return false
  return adminGithubIds().has(user.githubId)
}

/**
 * Use at the top of an admin-only route handler:
 *   const denied = await requireAdmin(request); if (denied) return denied
 */
export async function requireAdmin(request: NextRequest): Promise<NextResponse | null> {
  const user = await getCurrentUser(request)
  if (!user) {
    return NextResponse.json({ status: 'error', message: 'Authentication required' }, { status: 401 })
  }
  if (!isAdminUser(user)) {
    return NextResponse.json({ status: 'error', message: 'Admin access required' }, { status: 403 })
  }
  return null
}
