import { and, between, eq, gte, sql } from "drizzle-orm"
import { periodKey, periodRange, type PeriodKind } from "@devquest/core"
import { contributionDays, gsocTargets, pointsLedger, profileSnapshots, ratings, users } from "@devquest/db"
import { allTimeOnlyMetrics, type leaderboardMetrics } from "@devquest/contracts"
import type { Container } from "../../composition-root"

export type Metric = (typeof leaderboardMetrics)[number]

export const PERIOD_KINDS: PeriodKind[] = ["day", "week", "month", "year", "all", "rolling30"]

export function isAllTimeOnly(metric: Metric) {
  return (allTimeOnlyMetrics as readonly string[]).includes(metric)
}

export function currentPeriodKey(kind: PeriodKind, now = new Date()) {
  return periodKey(kind, now)
}

/** Date range (YYYY-MM-DD, inclusive) of a period key; null = all time. */
function rangeOf(key: string, now: Date): { from: string; to: string } | null {
  if (key === "rolling30") {
    const from = new Date(now)
    from.setUTCDate(from.getUTCDate() - 29)
    return { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) }
  }
  return periodRange(key)
}

export interface BoardRow {
  userId: string
  value: number
  language: string | null
}

/**
 * Board rows for one metric and period. Period boards are sums over contribution_days and
 * points_ledger, so no per-contest tables are needed. Each row carries the user's top
 * language for the language scope.
 */
export async function computeBoard(c: Container, metric: Metric, key: string, now = new Date()): Promise<BoardRow[]> {
  const range = rangeOf(key, now)
  const lang = sql<string | null>`lower(${profileSnapshots.topLanguages}->0->>'name')`

  if (metric === "points") {
    const where = range
      ? and(gte(pointsLedger.occurredAt, new Date(`${range.from}T00:00:00Z`)), sql`${pointsLedger.occurredAt} < (${range.to}::date + 1)`)
      : undefined
    const rows = await c.db
      .select({ userId: pointsLedger.userId, value: sql<number>`sum(${pointsLedger.amount})::bigint`, language: lang })
      .from(pointsLedger)
      .leftJoin(profileSnapshots, eq(profileSnapshots.userId, pointsLedger.userId))
      .where(where)
      .groupBy(pointsLedger.userId, profileSnapshots.topLanguages)
    return rows.map((r) => ({ ...r, value: Number(r.value) })).filter((r) => r.value > 0)
  }

  if (metric === "contributions") {
    const rows = await c.db
      .select({ userId: contributionDays.userId, value: sql<number>`sum(${contributionDays.count})::bigint`, language: lang })
      .from(contributionDays)
      .leftJoin(profileSnapshots, eq(profileSnapshots.userId, contributionDays.userId))
      .where(range ? between(contributionDays.date, range.from, range.to) : undefined)
      .groupBy(contributionDays.userId, profileSnapshots.topLanguages)
    return rows.map((r) => ({ ...r, value: Number(r.value) })).filter((r) => r.value > 0)
  }

  // Snapshot metrics: all-time only.
  if (key !== "all") return []
  if (metric === "game_rating") {
    // Anyone who has played a ranked duel; the UI marks ratings with few games as provisional.
    const rows = await c.db
      .select({ userId: ratings.userId, value: sql<number>`round(${ratings.rating})::int`, language: lang })
      .from(ratings)
      .leftJoin(profileSnapshots, eq(profileSnapshots.userId, ratings.userId))
      .where(gte(ratings.games, PROVISIONAL_GAMES))
    return rows.map((r) => ({ ...r, value: Number(r.value) }))
  }
  // Streak ranks the longest run of contribution days, as the old leaderboard did.
  const column = { stars: profileSnapshots.stars, followers: profileSnapshots.followers, repos: profileSnapshots.repos }[metric as "stars"]
  const field = { streak: "longestStreak", pull_requests: "pullRequests", reviews: "reviews" }[metric as "streak"]
  const value = column ? sql<number>`${column}` : sql<number>`coalesce((${profileSnapshots.stats}->>${field})::int, 0)`
  const rows = await c.db
    .select({ userId: profileSnapshots.userId, value, language: lang })
    .from(profileSnapshots)
    .innerJoin(users, eq(users.id, profileSnapshots.userId))
  return rows.map((r) => ({ ...r, value: Number(r.value) })).filter((r) => r.value > 0)
}

/** A rating shows on the board after this many ranked duels. */
export const PROVISIONAL_GAMES = 1

/** Users preparing for GSoC: anyone with at least one target org. */
export async function gsocAspirants(c: Container): Promise<Set<string>> {
  const rows = await c.db.selectDistinct({ userId: gsocTargets.userId }).from(gsocTargets)
  return new Set(rows.map((r) => r.userId))
}

/** Splits rows into the scopes they belong to: global, gsoc (aspirants), and language:<top language>. */
export function byScope(rows: BoardRow[], aspirants: Set<string> = new Set()): Map<string, { userId: string; value: number }[]> {
  const out = new Map<string, { userId: string; value: number }[]>([["global", []], ["gsoc", []]])
  for (const r of rows) {
    out.get("global")!.push({ userId: r.userId, value: r.value })
    if (aspirants.has(r.userId)) out.get("gsoc")!.push({ userId: r.userId, value: r.value })
    if (r.language) {
      const scope = `language:${r.language}`
      if (!out.has(scope)) out.set(scope, [])
      out.get(scope)!.push({ userId: r.userId, value: r.value })
    }
  }
  return out
}
