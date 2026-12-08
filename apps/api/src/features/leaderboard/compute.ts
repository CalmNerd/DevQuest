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

  if (range && metric === "streak") {
    // Longest run of consecutive contribution days inside the period (gaps and islands).
    const res = await c.db.execute<{ user_id: string; value: string; language: string | null }>(sql`
      select r.user_id, max(r.len) as value, lower(ps.top_languages->0->>'name') as language
      from (
        select user_id, count(*) as len
        from (
          select user_id, date - (row_number() over (partition by user_id order by date))::int as grp
          from dq.contribution_days
          where count > 0 and date between ${range.from}::date and ${range.to}::date
        ) d
        group by user_id, grp
      ) r
      left join dq.profile_snapshots ps on ps.user_id = r.user_id
      group by r.user_id, ps.top_languages
    `)
    return res.rows.map((r) => ({ userId: r.user_id, value: Number(r.value), language: r.language })).filter((r) => r.value > 0)
  }

  if (range && (metric === "stars" || metric === "followers" || metric === "repos")) {
    // Gained during the period: the last value on or before its end, minus the last value
    // before it started (or, for users first seen during the period, the first value in it).
    const col = sql.raw(`"${metric}"`)
    const res = await c.db.execute<{ user_id: string; value: string; language: string | null }>(sql`
      with h as (
        select user_id,
          (select ${col} from dq.profile_stat_history x where x.user_id = u.user_id and x.date <= ${range.to}::date order by x.date desc limit 1) as end_value,
          coalesce(
            (select ${col} from dq.profile_stat_history x where x.user_id = u.user_id and x.date < ${range.from}::date order by x.date desc limit 1),
            (select ${col} from dq.profile_stat_history x where x.user_id = u.user_id and x.date >= ${range.from}::date order by x.date asc limit 1)
          ) as start_value
        from (select distinct user_id from dq.profile_stat_history where date <= ${range.to}::date) u
      )
      select h.user_id, (h.end_value - h.start_value) as value, lower(ps.top_languages->0->>'name') as language
      from h
      join dq.users on dq.users.id = h.user_id
      left join dq.profile_snapshots ps on ps.user_id = h.user_id
      where h.end_value - h.start_value > 0
    `)
    return res.rows.map((r) => ({ userId: r.user_id, value: Number(r.value), language: r.language }))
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
