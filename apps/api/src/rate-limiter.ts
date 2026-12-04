import { sql } from "drizzle-orm"
import type { Database } from "@devquest/db"
import type { RateLimiter, RateLimitResult } from "@devquest/ports"

/**
 * Fixed-window rate limiter on Postgres: one upsert per call, shared by every API instance.
 * A new window starts when the stored one is older than `windowSeconds`.
 */
export class PostgresRateLimiter implements RateLimiter {
  constructor(private readonly db: Database) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const rows = await this.db.execute<{ count: number; window_start: Date }>(sql`
      insert into dq.rate_limits (key, window_start, count) values (${key}, now(), 1)
      on conflict (key) do update set
        count = case when dq.rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then 1 else dq.rate_limits.count + 1 end,
        window_start = case when dq.rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then now() else dq.rate_limits.window_start end
      returning count, window_start
    `)
    const row = rows.rows[0]
    const resetSeconds = Math.max(0, Math.ceil((new Date(row.window_start).getTime() + windowSeconds * 1000 - Date.now()) / 1000))
    return { allowed: row.count <= limit, remaining: Math.max(0, limit - row.count), resetSeconds }
  }
}
