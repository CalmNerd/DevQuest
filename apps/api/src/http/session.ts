import crypto from "node:crypto"
import type { Context } from "hono"
import { getCookie, setCookie, deleteCookie } from "hono/cookie"
import { and, eq, gt } from "drizzle-orm"
import { sessions, users, type User } from "@devquest/db"
import type { Container } from "../composition-root"

export const SESSION_TTL_SECONDS = 30 * 24 * 3600

/** `__Host-` pins the cookie to the frontend host over HTTPS with Path=/ and no Domain. */
export function sessionCookieName(c: Container) {
  return c.env.NODE_ENV === "production" ? "__Host-dq_session" : "dq_session"
}

const hash = (id: string) => crypto.createHash("sha256").update(id).digest("hex")

export async function createSession(c: Container, userId: string, meta: { userAgent?: string; ip?: string }) {
  const id = crypto.randomBytes(32).toString("base64url")
  await c.db.insert(sessions).values({
    id: hash(id),
    userId,
    expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
    userAgent: meta.userAgent?.slice(0, 256),
    ipHash: meta.ip ? crypto.createHmac("sha256", c.env.SESSION_SECRET).update(meta.ip).digest("hex").slice(0, 32) : null,
  })
  return id
}

export function setSessionCookie(ctx: Context, c: Container, id: string) {
  setCookie(ctx, sessionCookieName(c), id, {
    httpOnly: true,
    secure: c.env.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  })
}

export function clearSessionCookie(ctx: Context, c: Container) {
  deleteCookie(ctx, sessionCookieName(c), { path: "/", secure: c.env.NODE_ENV === "production" })
}

/** Session id from the cookie (browser via proxy) or `Authorization: Session <id>` (server components). */
export function readSessionId(ctx: Context, c: Container): string | null {
  const auth = ctx.req.header("authorization")
  const fromHeader = auth?.startsWith("Session ") ? auth.slice(8).trim() : null
  const id = fromHeader ?? getCookie(ctx, sessionCookieName(c)) ?? null
  if (!id || id.length < 32 || id.length > 128) return null
  return id
}

export async function resolveUser(c: Container, id: string | null): Promise<User | null> {
  if (!id) return null
  const [row] = await c.db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hash(id)), gt(sessions.expiresAt, new Date())))
    .limit(1)
  return row?.user ?? null
}

export async function destroySession(c: Container, id: string | null) {
  if (id) await c.db.delete(sessions).where(eq(sessions.id, hash(id)))
}
