import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth-utils'
import { isAdminUser } from '@/lib/admin'

/**
 * Admin access check. Admin is a role tied to the signed-in GitHub account
 * (ADMIN_GITHUB_IDS); there is no shared admin key and no separate admin cookie.
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser(request)
  if (!user) {
    return NextResponse.json(
      { status: 'error', authenticated: false, signedIn: false, message: 'Sign in with GitHub first' },
      { status: 401 },
    )
  }
  if (!isAdminUser(user)) {
    return NextResponse.json(
      { status: 'error', authenticated: false, signedIn: true, message: 'This account is not an admin' },
      { status: 403 },
    )
  }
  return NextResponse.json({ status: 'success', authenticated: true, signedIn: true, username: user.username })
}
