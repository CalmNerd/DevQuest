import crypto from "node:crypto"
import { historyRoutes } from "../features/games/history"
import { githubProxyRoutes } from "../features/github-proxy/routes"
import { Hono } from "hono"
import { ZodError } from "zod"
import * as Sentry from "@sentry/node"
import { sql } from "drizzle-orm"
import { NeedsReauthError } from "@devquest/github"
import type { Container } from "../composition-root"
import { ApiError } from "./errors"
import { safeEqual } from "./oauth-cookie"
import type { AppEnv } from "./router"
import { authRoutes } from "../features/auth/routes"
import { profileRoutes } from "../features/profile/routes"
import { platformRoutes } from "../features/platform/routes"
import { leaderboardRoutes } from "../features/leaderboard/routes"
import { cardRoutes } from "../features/cards/routes"
import { issueRoutes } from "../features/issues/routes"
import { repoRoutes } from "../features/repos/routes"
import { gsocRoutes } from "../features/gsoc/routes"
import { gsocPrepRoutes } from "../features/gsoc/prep"
import { sessionRoutes } from "../features/games/sessions"
import { duelRoutes } from "../features/games/duels"

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"])

export function createApp(c: Container) {
  const app = new Hono<AppEnv>()
  const webOrigin = new URL(c.env.WEB_ORIGIN).origin

  // Request id, passed on from the web app when present, echoed back and put on every log line.
  app.use("*", async (ctx, next) => {
    const incoming = ctx.req.header("x-request-id")
    const id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID()
    ctx.set("requestId", id)
    const started = Date.now()
    await next()
    ctx.header("x-request-id", id)
    c.log.info({ requestId: id, method: ctx.req.method, path: ctx.req.path, status: ctx.res.status, ms: Date.now() - started }, "request")
  })

  app.get("/healthz", (ctx) => ctx.json({ ok: true }))
  app.get("/readyz", async (ctx) => {
    await c.db.execute(sql`select 1`)
    return ctx.json({ ok: true })
  })

  app.use("/v1/*", async (ctx, next) => {
    // With PROXY_SECRET set, browser traffic must come through the web app's proxy.
    if (c.env.PROXY_SECRET && !safeEqual(c.env.PROXY_SECRET, ctx.req.header("x-dq-proxy-secret"))) {
      throw new ApiError(403, "forbidden", "Requests must go through the web app")
    }
    // CSRF: mutating requests must come from the frontend origin. Server-to-server calls
    // carry no Origin and authenticate with the Authorization header, never a cookie.
    if (MUTATING.has(ctx.req.method)) {
      const origin = ctx.req.header("origin")
      const serverToServer = !origin && ctx.req.header("authorization")?.startsWith("Session ")
      if (!serverToServer && origin !== webOrigin && !sameLocalOrigin(origin, webOrigin, c.env.NODE_ENV)) throw new ApiError(403, "forbidden", "Cross-origin request rejected")
    }
    await next()
    // Public reads set their own Cache-Control; everything else stays out of shared caches.
    if (!ctx.res.headers.has("Cache-Control")) ctx.header("Cache-Control", "private, no-store")
  })

  authRoutes(app, c)
  profileRoutes(app, c)
  platformRoutes(app, c)
  leaderboardRoutes(app, c)
  cardRoutes(app, c)
  issueRoutes(app, c)
  repoRoutes(app, c)
  githubProxyRoutes(app, c)
  gsocRoutes(app, c)
  gsocPrepRoutes(app, c)
  sessionRoutes(app, c)
  duelRoutes(app, c)
  historyRoutes(app, c)

  app.notFound((ctx) => ctx.json({ error: { code: "not_found", message: "Not found" } }, 404))
  app.onError((err, ctx) => {
    if (err instanceof ApiError) return ctx.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status as 400)
    if (err instanceof ZodError) return ctx.json({ error: { code: "bad_request", message: "Invalid request", details: err.flatten() } }, 400)
    if (err instanceof SyntaxError) return ctx.json({ error: { code: "bad_request", message: "Invalid JSON" } }, 400)
    if (err instanceof NeedsReauthError) return ctx.json({ error: { code: "needs_reauth", message: "Sign in with GitHub again" } }, 401)
    c.log.error({ requestId: ctx.get("requestId"), err }, "unhandled error")
    Sentry.captureException(err)
    return ctx.json({ error: { code: "internal", message: "Something went wrong" } }, 500)
  })
  return app
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])

/**
 * In development, localhost, 127.0.0.1 and [::1] on the same port are the same app: opening
 * the site at 127.0.0.1 while WEB_ORIGIN says localhost shouldn't break every button.
 */
function sameLocalOrigin(origin: string | undefined, webOrigin: string, env: string) {
  if (env === "production" || !origin) return false
  try {
    const a = new URL(origin)
    const b = new URL(webOrigin)
    return LOOPBACK.has(a.hostname) && LOOPBACK.has(b.hostname) && a.port === b.port && a.protocol === b.protocol
  } catch {
    return false
  }
}
