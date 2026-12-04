import type { Hono } from "hono"
import { and, eq, isNotNull, max, sql } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { EVENT_ACHIEVEMENTS, evaluateAchievements, powerProgress } from "@devquest/core"
import { gameSessions, gsocOrgs, gsocTargets, ratings, userAchievements, users } from "@devquest/db"
import type { Container } from "../../composition-root"
import { notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { achievementInput, loadSnapshot, totalPoints } from "../profile/metrics"
import { ensureProfile, requester } from "../profile/lookup"

/** Compact JSON the web app's card renderer reads. Cards read stored data; only a first-ever view of a login calls GitHub. */
export function cardRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.card, async ({ ctx, params, user }) => {
    // A card for someone not on DevQuest yet looks them up once, like a profile view.
    const u = await ensureProfile(c, params.login, requester(ctx, user))
    const snap = await loadSnapshot(c, u.id)
    const points = await totalPoints(c, u.id)
    const p = powerProgress(points)
    const rank = await c.leaderboard.rankOf({ metric: "points", period: "all", scope: "global" }, u.id)
    const s = snap?.stats
    const events = (await c.db.select().from(userAchievements).where(eq(userAchievements.userId, u.id))).flatMap((r) =>
      EVENT_ACHIEVEMENTS[r.code] ? [{ code: r.code, level: 1, name: EVENT_ACHIEVEMENTS[r.code].name, tier: EVENT_ACHIEVEMENTS[r.code].tier as string }] : [],
    )
    const achievements = [
      ...events,
      ...evaluateAchievements(achievementInput(snap))
        .sort((a, b) => b.level - a.level)
        .map((a) => ({ code: a.code, level: a.level, name: a.name, tier: a.tier as string })),
    ].slice(0, 6)

    const [rating] = await c.db.select().from(ratings).where(eq(ratings.userId, u.id))
    const [daily] = await c.db
      .select({ best: max(gameSessions.score) })
      .from(gameSessions)
      .where(and(eq(gameSessions.userId, u.id), isNotNull(gameSessions.dailyKey), isNotNull(gameSessions.finishedAt)))
    const gameRank = rating ? await c.leaderboard.rankOf({ metric: "game_rating", period: "all", scope: "global" }, u.id) : null
    const gsocRows = await c.db
      .select({ name: gsocOrgs.name, prs: gsocTargets.prs, mergedPrs: gsocTargets.mergedPrs, issues: gsocTargets.issues, reviews: gsocTargets.reviews })
      .from(gsocTargets)
      .innerJoin(gsocOrgs, eq(gsocOrgs.id, gsocTargets.orgId))
      .where(eq(gsocTargets.userId, u.id))
    const total = (k: "prs" | "mergedPrs" | "issues" | "reviews") => gsocRows.reduce((n, r) => n + r[k], 0)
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
        game: rating
          ? { rating: Math.round(rating.rating), games: rating.games, wins: rating.wins, rank: gameRank?.rank ?? null, bestDaily: daily?.best ?? null }
          : null,
        gsoc: gsocRows.length
          ? { orgs: gsocRows.map((r) => r.name), prs: total("prs"), mergedPrs: total("mergedPrs"), issues: total("issues"), reviews: total("reviews") }
          : null,
      },
    }
  })
}
