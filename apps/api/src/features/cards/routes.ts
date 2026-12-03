import type { Hono } from "hono"
import { sql } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { evaluateAchievements, powerProgress } from "@devquest/core"
import { users } from "@devquest/db"
import type { Container } from "../../composition-root"
import { notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { achievementInput, loadSnapshot, totalPoints } from "../profile/metrics"

/** Compact JSON the web app's card renderer reads. Cards never call GitHub. */
export function cardRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.card, async ({ ctx, params }) => {
    const [u] = await c.db.select().from(users).where(sql`lower(${users.login}) = lower(${params.login})`).limit(1)
    if (!u) throw notFound("No DevQuest user with that login")
    const snap = await loadSnapshot(c, u.id)
    const points = await totalPoints(c, u.id)
    const p = powerProgress(points)
    const rank = await c.leaderboard.rankOf({ metric: "points", period: "all", scope: "global" }, u.id)
    const s = snap?.stats
    const achievements = evaluateAchievements(achievementInput(snap))
      .sort((a, b) => b.level - a.level)
      .slice(0, 6)
      .map((a) => ({ code: a.code, level: a.level, name: a.name, tier: a.tier }))
    ctx.header("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400")
    return {
      card: {
        login: u.login,
        name: u.name,
        avatarUrl: u.avatarUrl,
        syncedAt: snap?.syncedAt.toISOString() ?? null,
        stats: {
          contributions: s?.totalContributions ?? 0,
          stars: snap?.stars ?? 0,
          followers: snap?.followers ?? 0,
          pullRequests: s?.pullRequests ?? 0,
          reviews: s?.reviews ?? 0,
          issues: s?.issues ?? 0,
          currentStreak: s?.currentStreak ?? 0,
          longestStreak: s?.longestStreak ?? 0,
        },
        topLanguages: (snap?.topLanguages ?? []).slice(0, 6),
        power: { points, level: p.level, progressPercent: p.progressPercent, pointsToNext: p.pointsToNext },
        rank: { points: rank?.rank ?? null, periodKey: "all" },
        achievements,
      },
    }
  })
}
