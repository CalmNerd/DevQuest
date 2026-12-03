import type { Hono } from "hono"
import { and, asc, between, eq, sql } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { contributionDays, profileSnapshots, syncState, users } from "@devquest/db"
import type { Container } from "../../composition-root"
import { ApiError, notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { SYNC_DEDUPE } from "./sync"

const REFRESH_COOLDOWN_MS = 10 * 60_000

export function profileRoutes(app: Hono<AppEnv>, c: Container) {
  const byLogin = async (login: string) => {
    const [u] = await c.db.select().from(users).where(sql`lower(${users.login}) = lower(${login})`).limit(1)
    if (!u) throw notFound("No DevQuest user with that login")
    return u
  }

  mount(app, c, routes.user, async ({ ctx, params }) => {
    const u = await byLogin(params.login)
    const [snap] = await c.db.select().from(profileSnapshots).where(eq(profileSnapshots.userId, u.id)).limit(1)
    ctx.header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600")
    return {
      profile: {
        login: u.login,
        name: u.name,
        avatarUrl: u.avatarUrl,
        syncedAt: snap?.syncedAt.toISOString() ?? null,
        followers: snap?.followers ?? 0,
        stars: snap?.stars ?? 0,
        repos: snap?.repos ?? 0,
        stats: (snap?.stats as unknown as Record<string, unknown> | undefined) ?? null,
        topLanguages: snap?.topLanguages ?? [],
      },
    }
  })

  mount(app, c, routes.userContributions, async ({ ctx, params, query }) => {
    const span = (Date.parse(query.to) - Date.parse(query.from)) / 86_400_000
    if (!(span >= 0 && span <= 366)) throw new ApiError(400, "bad_request", "Range must be 0–366 days")
    const u = await byLogin(params.login)
    const days = await c.db
      .select({ date: contributionDays.date, count: contributionDays.count })
      .from(contributionDays)
      .where(and(eq(contributionDays.userId, u.id), between(contributionDays.date, query.from, query.to)))
      .orderBy(asc(contributionDays.date))
    ctx.header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600")
    return { days }
  })

  // Refresh button: deduplicated, at most once every 10 minutes per user.
  mount(app, c, routes.meSync, async ({ user }) => {
    const [state] = await c.db.select().from(syncState).where(eq(syncState.userId, user.id)).limit(1)
    if (state?.lastIncremental && Date.now() - state.lastIncremental.getTime() < REFRESH_COOLDOWN_MS) return { queued: false }
    const id = await c.jobs.enqueue("github.sync-user", { userId: user.id }, { dedupeKey: SYNC_DEDUPE(user.id), priority: 10 })
    return { queued: id !== null }
  })
}
