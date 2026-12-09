import { eq, inArray, sql } from "drizzle-orm"
import { completedYearsSince, powerProgress, type AchievementInput } from "@devquest/core"
import { pointsLedger, profileSnapshots, type ProfileStats } from "@devquest/db"
import type { Container } from "../../composition-root"

/** Snapshot → the numbers achievements, comparisons and cards are judged on. */
export function achievementInput(snap: { stats: ProfileStats; followers: number; stars: number; repos: number; topLanguages: { name: string }[] } | undefined): AchievementInput {
  const s = snap?.stats
  return {
    followers: snap?.followers ?? 0,
    stars: snap?.stars ?? 0,
    contributions: s?.totalContributions ?? 0,
    languages: snap?.topLanguages.length ?? 0,
    repositories: snap?.repos ?? 0,
    longestStreak: s?.longestStreak ?? 0,
    accountAgeYears: completedYearsSince(s?.createdAt ?? null),
    issues: s?.issues ?? 0,
    pullRequests: s?.pullRequests ?? 0,
    reviews: s?.reviews ?? 0,
  }
}

export async function loadSnapshot(c: Container, userId: string) {
  const [snap] = await c.db.select().from(profileSnapshots).where(eq(profileSnapshots.userId, userId)).limit(1)
  return snap
}

export async function totalPoints(c: Container, userId: string): Promise<number> {
  const [row] = await c.db
    .select({ total: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)::int` })
    .from(pointsLedger)
    .where(eq(pointsLedger.userId, userId))
  return row?.total ?? 0
}

/** Lifetime points for several users at once (users with no ledger rows get 0). */
export async function totalPointsFor(c: Container, userIds: string[]): Promise<Map<string, number>> {
  const out = new Map(userIds.map((id) => [id, 0]))
  if (!userIds.length) return out
  const rows = await c.db
    .select({ userId: pointsLedger.userId, total: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)::bigint` })
    .from(pointsLedger)
    .where(inArray(pointsLedger.userId, userIds))
    .groupBy(pointsLedger.userId)
  for (const r of rows) out.set(r.userId, Number(r.total))
  return out
}

export interface Power {
  points: number
  level: number
  progressPercent: number
  pointsToNext: number
}

/**
 * The one power level: powerProgress over the user's lifetime points (every synced
 * contribution day plus achievements). Profile, hover card, leaderboards, compare and
 * cards all go through this, so they can't disagree.
 */
export function powerFor(points: number): Power {
  const p = powerProgress(points)
  return { points, level: p.level, progressPercent: p.progressPercent, pointsToNext: p.pointsToNext }
}

export async function powerOf(c: Container, userId: string): Promise<Power> {
  return powerFor(await totalPoints(c, userId))
}
