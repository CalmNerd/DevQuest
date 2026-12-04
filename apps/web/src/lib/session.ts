import crypto from 'crypto'
import type { NextRequest, NextResponse } from 'next/server'
import { eq, lt } from 'drizzle-orm'
import { db } from '@/services/database/db-http.service'
import { sessions } from '@/lib/schema'

/**
 * Server-side sessions.
 *
 * The cookie holds an opaque random id (32 bytes). Only its SHA-256 hash is stored in the
 * `sessions` table, so a database leak does not hand out live sessions. Deleting the row
 * logs the user out everywhere.
 */

const isProduction = process.env.NODE_ENV === 'production'

/** `__Host-` binds the cookie to this exact host over HTTPS with Path=/ and no Domain. */
// Distinct from the new API's __Host-dq_session while both run side by side (phase 1–3).
export const SESSION_COOKIE = isProduction ? '__Host-dq_legacy_session' : 'dq_legacy_session'
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60

interface SessionData {
  userId: string
  createdAt: string
  userAgent?: string
}

export function hashSessionId(id: string): string {
  return crypto.createHash('sha256').update(id).digest('hex')
}

export async function createSession(userId: string, request?: NextRequest): Promise<string> {
  const id = crypto.randomBytes(32).toString('base64url')
  const data: SessionData = {
    userId,
    createdAt: new Date().toISOString(),
    userAgent: request?.headers.get('user-agent')?.slice(0, 256) ?? undefined,
  }
  await db.insert(sessions).values({
    sid: hashSessionId(id),
    sess: data,
    expire: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
  })
  return id
}

export function setSessionCookie(response: NextResponse, id: string) {
  response.cookies.set(SESSION_COOKIE, id, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
  // Remove the old unsigned cookie from browsers that still carry it.
  response.cookies.set('user_id', '', { path: '/', maxAge: 0 })
}

export function getSessionId(request: NextRequest): string | null {
  const value = request.cookies.get(SESSION_COOKIE)?.value
  if (!value || value.length < 32 || value.length > 128) return null
  return value
}

/** Returns the user id for a valid, unexpired session, or null. */
export async function getSessionUserId(request: NextRequest): Promise<string | null> {
  const id = getSessionId(request)
  if (!id) return null
  const [row] = await db.select().from(sessions).where(eq(sessions.sid, hashSessionId(id))).limit(1)
  if (!row) return null
  if (row.expire.getTime() <= Date.now()) {
    await db.delete(sessions).where(eq(sessions.sid, row.sid))
    return null
  }
  const data = row.sess as Partial<SessionData>
  return typeof data.userId === 'string' ? data.userId : null
}

export async function destroySession(request: NextRequest): Promise<void> {
  const id = getSessionId(request)
  if (!id) return
  await db.delete(sessions).where(eq(sessions.sid, hashSessionId(id)))
}

export async function deleteExpiredSessions(): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expire, new Date()))
}
