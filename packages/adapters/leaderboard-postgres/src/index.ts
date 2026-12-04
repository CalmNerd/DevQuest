import { and, asc, between, count, eq } from "drizzle-orm"
import { lbEntries, type Database } from "@devquest/db"
import type { Leaderboard, LeaderboardEntry, LeaderboardKey } from "@devquest/ports"

/**
 * Leaderboard stored in Postgres (dq.lb_entries). leaderboard.refresh computes rows from
 * contribution_days and points_ledger and replaces each board in one transaction.
 */
export class PostgresLeaderboard implements Leaderboard {
  constructor(private readonly db: Database) {}

  private where(k: LeaderboardKey) {
    return and(eq(lbEntries.metric, k.metric), eq(lbEntries.periodKey, k.period), eq(lbEntries.scope, k.scope))
  }

  async replace(key: LeaderboardKey, rows: { userId: string; value: number }[]): Promise<void> {
    const ranked = [...rows].sort((a, b) => b.value - a.value || a.userId.localeCompare(b.userId))
    await this.db.transaction(async (tx) => {
      await tx.delete(lbEntries).where(this.where(key))
      for (let i = 0; i < ranked.length; i += 1000) {
        const chunk = ranked.slice(i, i + 1000).map((r, j) => ({
          metric: key.metric,
          periodKey: key.period,
          scope: key.scope,
          userId: r.userId,
          value: r.value,
          rank: i + j + 1,
        }))
        if (chunk.length) await tx.insert(lbEntries).values(chunk)
      }
    })
  }

  async range(key: LeaderboardKey, { offset, limit }: { offset: number; limit: number }): Promise<LeaderboardEntry[]> {
    const rows = await this.db
      .select({ userId: lbEntries.userId, value: lbEntries.value, rank: lbEntries.rank })
      .from(lbEntries)
      .where(and(this.where(key), between(lbEntries.rank, offset + 1, offset + limit)))
      .orderBy(asc(lbEntries.rank))
    return rows
  }

  async rankOf(key: LeaderboardKey, userId: string): Promise<LeaderboardEntry | null> {
    const [row] = await this.db
      .select({ userId: lbEntries.userId, value: lbEntries.value, rank: lbEntries.rank })
      .from(lbEntries)
      .where(and(this.where(key), eq(lbEntries.userId, userId)))
      .limit(1)
    return row ?? null
  }

  async count(key: LeaderboardKey): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(lbEntries).where(this.where(key))
    return Number(row?.n ?? 0)
  }

  async around(key: LeaderboardKey, userId: string, radius: number): Promise<LeaderboardEntry[]> {
    const me = await this.rankOf(key, userId)
    if (!me) return []
    const offset = Math.max(0, me.rank - 1 - radius)
    return this.range(key, { offset, limit: me.rank + radius - offset })
  }
}
