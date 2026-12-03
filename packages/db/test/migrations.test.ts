import { describe, expect, it } from "vitest"
import { sql } from "drizzle-orm"
import { createDb, createPool, runMigrations } from "../src/index"

const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)("migrations", () => {
  it("apply cleanly and create the dq schema", async () => {
    const pool = createPool(url!, 1)
    const db = createDb(pool)
    try {
      await runMigrations(pool)
      await runMigrations(pool) // idempotent
      const res = await db.execute(sql`select count(*)::int as n from information_schema.tables where table_schema = 'dq'`)
      expect((res.rows[0] as { n: number }).n).toBeGreaterThanOrEqual(12)
    } finally {
      await pool.end()
    }
  })
})
