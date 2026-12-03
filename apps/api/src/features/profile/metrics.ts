import { eq, sql } from "drizzle-orm"
import { completedYearsSince, type AchievementInput } from "@devquest/core"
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
