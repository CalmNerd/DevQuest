import { z } from "zod"
import { eq, sql } from "drizzle-orm"
import { achievementPoints, contributionPoints, evaluateAchievements } from "@devquest/core"
import { contributionDays, pointsLedger, userAchievements } from "@devquest/db"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { achievementInput, loadSnapshot } from "../profile/metrics"

const payload = z.object({ userId: z.string().uuid() })

/** points.apply: runs applyPoints in the background after a sync. */
export function pointsApplyJob(c: Container): JobDefinition<z.infer<typeof payload>> {
  return {
    name: "points.apply",
    schema: payload,
    concurrency: { key: (p) => p.userId, limit: 1 },
    retry: { attempts: 3, backoff: "exponential", delayMs: 5_000 },
    async handler({ userId }) {
      await applyPoints(c, userId)
    },
  }
}

/**
 * Turns a user's synced data into ledger rows and achievement unlocks. Rules are pure
 * functions in packages/core; rows are keyed by (user, source, ref), so running it twice
 * changes nothing and the ledger can always be rebuilt.
 */
export async function applyPoints(c: Container, userId: string) {
  const snap = await loadSnapshot(c, userId)
  if (!snap) return
  const days = await c.db.select({ date: contributionDays.date, count: contributionDays.count }).from(contributionDays).where(eq(contributionDays.userId, userId))
  const achievements = evaluateAchievements(achievementInput(snap))
  const now = new Date()

  await c.db.transaction(async (tx) => {
    // Contribution points follow the day's count (a day's count can still grow while it's today).
    const contrib = contributionPoints(days).map((r) => ({ ...r, userId }))
    for (let i = 0; i < contrib.length; i += 500) {
      await tx
        .insert(pointsLedger)
        .values(contrib.slice(i, i + 500))
        .onConflictDoUpdate({ target: [pointsLedger.userId, pointsLedger.source, pointsLedger.ref], set: { amount: sql`excluded.amount` } })
    }
    // Achievement levels are earned once and kept.
    const ach = achievementPoints(achievements, now).map((r) => ({ ...r, userId }))
    if (ach.length) await tx.insert(pointsLedger).values(ach).onConflictDoNothing()
    for (const a of achievements) {
      await tx
        .insert(userAchievements)
        .values({ userId, code: a.code, level: a.level, unlockedAt: now })
        .onConflictDoUpdate({
          target: [userAchievements.userId, userAchievements.code],
          set: { level: sql`greatest(${userAchievements.level}, excluded.level)`, updatedAt: now },
        })
    }
  })
}
