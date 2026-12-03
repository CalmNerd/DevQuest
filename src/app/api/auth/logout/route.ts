import { NextRequest, NextResponse } from 'next/server'
import { clearSessionCookie, destroySession } from '@/lib/session'
import { safeReturnPath } from '@/lib/security/return-path'

/** Deletes the server-side session (logging out everywhere it was used) and clears the cookie. */
export async function POST(request: NextRequest) {
  try {
    await destroySession(request)
  } catch (error) {
    console.error('Error deleting session during logout:', error)
  }
  const response = NextResponse.json({ success: true, message: 'Logged out successfully' })
  clearSessionCookie(response)
  return response
}

export async function GET(request: NextRequest) {
  try {
    await destroySession(request)
  } catch (error) {
    console.error('Error deleting session during logout:', error)
  }
  const returnPath = safeReturnPath(request.nextUrl.searchParams.get('returnUrl'))
  const response = NextResponse.redirect(new URL(returnPath, request.url))
  clearSessionCookie(response)
  return response
}
