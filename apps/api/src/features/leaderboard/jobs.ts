import { z } from "zod"
import { and, eq, inArray } from "drizzle-orm"
import { leaderboardMetrics } from "@devquest/contracts"
import { periodsEndingOn } from "@devquest/core"
import { lbArchive, lbEntries } from "@devquest/db"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { byScope, computeBoard, currentPeriodKey, gsocAspirants, isAllTimeOnly, PERIOD_KINDS } from "./compute"

const empty = z.object({}).passthrough() as unknown as z.ZodType<Record<string, never>>

/** leaderboard.refresh: rebuilds every current board (metric × period × scope) through the Leaderboard port. */
export function leaderboardRefreshJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "leaderboard.refresh",
    schema: empty,
    concurrency: { limit: 1 },
    async handler(_p, ctx) {
      const now = new Date()
      const aspirants = await gsocAspirants(c)
      let boards = 0
      for (const metric of leaderboardMetrics) {
        for (const kind of PERIOD_KINDS) {
          if (isAllTimeOnly(metric) && kind !== "all") continue
          const key = currentPeriodKey(kind, now)
          for (const [scope, rows] of byScope(await computeBoard(c, metric, key, now), aspirants)) {
            await c.leaderboard.replace({ metric, period: key, scope }, rows)
            boards++
          }
        }
      }
      ctx.log.info(`leaderboard.refresh rebuilt ${boards} boards`)
    },
  }
}

const closePayload = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })

/**
 * leaderboard.close-period: daily at 00:05 UTC, freezes the periods that ended yesterday
 * (day, and week/month/year on their last day) into lb_archive with final values, then
 * drops their live rows.
 */
export function leaderboardClosePeriodJob(c: Container): JobDefinition<z.infer<typeof closePayload>> {
  return {
    name: "leaderboard.close-period",
    schema: closePayload,
    concurrency: { limit: 1 },
    async handler({ day }, ctx) {
      const yesterday = day ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
      const keys = periodsEndingOn(yesterday)
      const aspirants = await gsocAspirants(c)
      for (const key of keys) {
        for (const metric of leaderboardMetrics) {
          if (isAllTimeOnly(metric)) continue
          for (const [scope, rows] of byScope(await computeBoard(c, metric, key), aspirants)) {
            const ranked = [...rows].sort((a, b) => b.value - a.value || a.userId.localeCompare(b.userId))
            await c.db.transaction(async (tx) => {
              await tx.delete(lbArchive).where(and(eq(lbArchive.metric, metric), eq(lbArchive.periodKey, key), eq(lbArchive.scope, scope)))
              for (let i = 0; i < ranked.length; i += 1000) {
                const chunk = ranked.slice(i, i + 1000).map((r, j) => ({ metric, periodKey: key, scope, userId: r.userId, value: r.value, rank: i + j + 1 }))
                if (chunk.length) await tx.insert(lbArchive).values(chunk)
              }
            })
          }
        }
        await c.db.delete(lbEntries).where(inArray(lbEntries.periodKey, [key]))
      }
      ctx.log.info(`leaderboard.close-period archived ${keys.join(", ")}`)
    },
  }
}
