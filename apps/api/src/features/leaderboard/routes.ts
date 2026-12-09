import type { Hono } from "hono"
import { and, desc, eq, inArray } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { previousPeriodKey } from "@devquest/core"
import { jobRuns, lbArchive, profileSnapshots, users } from "@devquest/db"
import type { LeaderboardEntry } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { ApiError } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { decodeCursor, encodeCursor } from "../../http/cursor"
import { currentPeriodKey, isAllTimeOnly, type Metric } from "./compute"
import { powerFor, totalPointsFor } from "../profile/metrics"

export function leaderboardRoutes(app: Hono<AppEnv>, c: Container) {
  /**
   * Adds user details, the rank from the previous period of the same kind (rank-change arrows),
   * and each user's live power level from the shared formula, so a row never shows a level
   * that differs from their profile or hover card between board rebuilds.
   */
  async function decorate(metric: string, periodKey: string, scope: string, entries: LeaderboardEntry[]) {
    if (!entries.length) return []
    const ids = entries.map((e) => e.userId)
    const people = await c.db
      .select({ id: users.id, login: users.login, name: users.name, avatarUrl: users.avatarUrl, stats: profileSnapshots.stats, followers: profileSnapshots.followers, repos: profileSnapshots.repos })
      .from(users)
      .leftJoin(profileSnapshots, eq(profileSnapshots.userId, users.id))
      .where(inArray(users.id, ids))
    const prevKey = previousPeriodKey(periodKey)
    const prev = prevKey
      ? await c.db
          .select({ userId: lbArchive.userId, rank: lbArchive.rank })
          .from(lbArchive)
          .where(and(eq(lbArchive.metric, metric), eq(lbArchive.periodKey, prevKey), eq(lbArchive.scope, scope), inArray(lbArchive.userId, ids)))
      : []
    const points = await totalPointsFor(c, ids)
    const byId = new Map(people.map((p) => [p.id, p]))
    const prevRank = new Map(prev.map((p) => [p.userId, p.rank]))
    return entries.flatMap((e) => {
      const p = byId.get(e.userId)
      if (!p) return []
      const user = {
        login: p.login,
        name: p.name,
        avatarUrl: p.avatarUrl,
        bio: p.stats?.bio ?? null,
        location: p.stats?.location ?? null,
        followers: p.followers ?? undefined,
        publicRepos: p.repos ?? undefined,
        createdAt: p.stats?.createdAt ?? null,
      }
      const power = powerFor(points.get(e.userId) ?? 0)
      return [{ rank: e.rank, value: e.value, previousRank: prevRank.get(e.userId) ?? null, power: { points: power.points, level: power.level }, user }]
    })
  }

  function keyFor(metric: Metric, period: Parameters<typeof currentPeriodKey>[0]) {
    if (isAllTimeOnly(metric) && period !== "all") throw new ApiError(400, "bad_request", `${metric} only has an all-time board`)
    return currentPeriodKey(period)
  }

  mount(app, c, routes.leaderboard, async ({ ctx, params, query }) => {
    const periodKey = keyFor(params.metric, query.period)
    const offset = decodeCursor(query.cursor)
    const key = { metric: params.metric, period: periodKey, scope: query.scope }
    const [entries, total, [refreshed]] = await Promise.all([
      c.leaderboard.range(key, { offset, limit: query.limit + 1 }),
      c.leaderboard.count(key),
      c.db
        .select({ at: jobRuns.finishedAt })
        .from(jobRuns)
        .where(and(eq(jobRuns.job, "leaderboard.refresh"), eq(jobRuns.status, "succeeded")))
        .orderBy(desc(jobRuns.finishedAt))
        .limit(1),
    ])
    const more = entries.length > query.limit
    const items = await decorate(params.metric, periodKey, query.scope, entries.slice(0, query.limit))
    ctx.header("Cache-Control", "public, s-maxage=60, stale-while-revalidate=600")
    return {
      items,
      nextCursor: more ? encodeCursor(offset + query.limit) : null,
      periodKey,
      previousPeriodKey: previousPeriodKey(periodKey),
      scope: query.scope,
      total,
      updatedAt: refreshed?.at?.toISOString() ?? null,
    }
  })

  mount(app, c, routes.leaderboardMe, async ({ user, params, query }) => {
    const periodKey = keyFor(params.metric, query.period)
    const key = { metric: params.metric, period: periodKey, scope: query.scope }
    const around = await decorate(params.metric, periodKey, query.scope, await c.leaderboard.around(key, user.id, 2))
    return { me: around.find((e) => e.user.login === user.login) ?? null, around, periodKey }
  })

  mount(app, c, routes.leaderboardArchive, async ({ ctx, params, query }) => {
    const rows = await c.db
      .select({ userId: lbArchive.userId, value: lbArchive.value, rank: lbArchive.rank })
      .from(lbArchive)
      .where(and(eq(lbArchive.metric, params.metric), eq(lbArchive.periodKey, query.periodKey), eq(lbArchive.scope, query.scope)))
      .orderBy(lbArchive.rank)
      .limit(query.limit)
    ctx.header("Cache-Control", "public, s-maxage=3600")
    return { items: await decorate(params.metric, query.periodKey, query.scope, rows) }
  })
}
