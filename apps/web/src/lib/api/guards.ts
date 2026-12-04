import 'server-only'
import { NextResponse } from 'next/server'
import { ApiError } from '@devquest/api-client'
import { serverApi } from './server'

/**
 * Route-handler guards that ask the API who is signed in. The web app has no database, so
 * these replace the old session lookups that needed DATABASE_URL here.
 */
export async function viewer() {
  try {
    return (await serverApi().call('me')).user
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

/** Returns a 401 response when nobody is signed in, otherwise null. */
export async function requireSignedIn(): Promise<NextResponse | null> {
  return (await viewer()) ? null : NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 })
}

/** Returns a 401/403 response unless an admin is signed in, otherwise null. */
export async function requireAdminViewer(): Promise<NextResponse | null> {
  const user = await viewer()
  if (!user) return NextResponse.json({ success: false, error: 'Sign in required' }, { status: 401 })
  if (user.role !== 'admin') return NextResponse.json({ success: false, error: 'Admin access required' }, { status: 403 })
  return null
}
