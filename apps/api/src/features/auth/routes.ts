import crypto from "node:crypto"
import type { Hono } from "hono"
import { getCookie, setCookie, deleteCookie } from "hono/cookie"
import { eq } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { safeReturnPath } from "@devquest/core"
import { githubAccounts, syncState, users } from "@devquest/db"
import { authorizeUrl, exchangeCode, fetchAuthenticatedUser } from "@devquest/github"
import type { Container } from "../../composition-root"
import { mount, type AppEnv } from "../../http/router"
import { signOAuthCookie, verifyOAuthCookie, safeEqual } from "../../http/oauth-cookie"
import { clearSessionCookie, createSession, destroySession, setSessionCookie } from "../../http/session"
import { SYNC_DEDUPE } from "../profile/sync"

const OAUTH_COOKIE_MAX_AGE = 600

export function authRoutes(app: Hono<AppEnv>, c: Container) {
  const prod = c.env.NODE_ENV === "production"
  const oauthCookie = prod ? "__Host-dq_oauth" : "dq_oauth"
  const callbackUrl = `${new URL(c.env.WEB_ORIGIN).origin}/api/v1/auth/github/callback`
  const creds = { clientId: c.env.GITHUB_APP_CLIENT_ID, clientSecret: c.env.GITHUB_APP_CLIENT_SECRET }
  const web = (path: string) => new URL(path, c.env.WEB_ORIGIN).toString()

  mount(app, c, routes.authStart, async ({ ctx, query }) => {
    const state = crypto.randomBytes(32).toString("base64url")
    const returnPath = safeReturnPath(query.return, "/me")
    setCookie(ctx, oauthCookie, signOAuthCookie(c.env.SESSION_SECRET, state, returnPath), {
      httpOnly: true,
      secure: prod,
      sameSite: "Lax",
      path: "/",
      maxAge: OAUTH_COOKIE_MAX_AGE,
    })
    return ctx.redirect(authorizeUrl(creds, { redirectUri: callbackUrl, state }), 302)
  })

  mount(app, c, routes.authCallback, async ({ ctx, query }) => {
    const stored = verifyOAuthCookie(c.env.SESSION_SECRET, getCookie(ctx, oauthCookie))
    deleteCookie(ctx, oauthCookie, { path: "/", secure: prod })
    if (!stored || !safeEqual(stored.state, query.state)) return ctx.redirect(web("/?error=oauth_state_mismatch"), 302)
    if (!query.code) return ctx.redirect(web("/?error=oauth_cancelled"), 302)

    let tokens
    let gh
    try {
      tokens = await exchangeCode(creds, query.code, callbackUrl, c.fetch)
      gh = await fetchAuthenticatedUser(tokens.accessToken, c.fetch)
    } catch (error) {
      c.log.warn({ err: error instanceof Error ? error.message : error }, "GitHub sign-in failed")
      return ctx.redirect(web("/?error=github_signin_failed"), 302)
    }

    const role = c.env.ADMIN_GITHUB_IDS.includes(String(gh.id)) ? ("admin" as const) : ("user" as const)
    // A profile someone looked up before has public data only: claim it and re-pull everything with this token.
    const [prior] = await c.db.select({ claimed: users.claimed }).from(users).where(eq(users.githubId, gh.id)).limit(1)
    const [user] = await c.db
      .insert(users)
      .values({ githubId: gh.id, login: gh.login, name: gh.name, avatarUrl: gh.avatar_url, country: gh.location, role })
      .onConflictDoUpdate({ target: users.githubId, set: { login: gh.login, name: gh.name, avatarUrl: gh.avatar_url, role, claimed: true, updatedAt: new Date() } })
      .returning()
    await c.broker.storeTokens(user.id, tokens)
    await c.db.update(syncState).set({ error: null }).where(eq(syncState.userId, user.id))

    const sessionId = await createSession(c, user.id, {
      userAgent: ctx.req.header("user-agent"),
      ip: ctx.req.header("x-forwarded-for")?.split(",")[0]?.trim(),
    })
    setSessionCookie(ctx, c, sessionId)
    await c.jobs.enqueue("github.sync-user", { userId: user.id, ...(prior && !prior.claimed ? { full: true } : {}) }, { dedupeKey: SYNC_DEDUPE(user.id), priority: 10 })
    return ctx.redirect(web(safeReturnPath(stored.returnPath, "/me")), 302)
  })

  mount(app, c, routes.logout, async ({ ctx }) => {
    await destroySession(c, ctx.get("sessionId"))
    clearSessionCookie(ctx, c)
    return { ok: true as const }
  })

  mount(app, c, routes.me, async ({ user }) => {
    const [account] = await c.db.select({ status: githubAccounts.status }).from(githubAccounts).where(eq(githubAccounts.userId, user.id)).limit(1)
    const [sync] = await c.db.select().from(syncState).where(eq(syncState.userId, user.id)).limit(1)
    return {
      user: {
        id: user.id,
        githubId: user.githubId,
        login: user.login,
        name: user.name,
        avatarUrl: user.avatarUrl,
        role: user.role,
        githubStatus: account?.status ?? "missing",
        sync: {
          lastFullSync: sync?.lastFullSync?.toISOString() ?? null,
          lastIncremental: sync?.lastIncremental?.toISOString() ?? null,
          error: sync?.error ?? null,
        },
      },
    }
  })
}
