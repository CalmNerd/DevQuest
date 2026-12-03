import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth-utils'
import { isAdminUser } from '@/lib/admin'

export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
    }

    // Never return the stored token, even encrypted.
    const { githubToken, ...safeUser } = user
    return NextResponse.json({ success: true, user: { ...safeUser, isAdmin: isAdminUser(user) } })
  } catch (error) {
    console.error('Error fetching current user:', error)
    return NextResponse.json({ error: 'Failed to fetch user information' }, { status: 500 })
  }
}
