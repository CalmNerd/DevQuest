import { afterAll, beforeAll, describe } from "vitest"
import { leaderboardContract } from "@devquest/ports/testing"
import { createDb, createPool, runMigrations, type Database } from "@devquest/db"
import { PostgresLeaderboard } from "../src/index"

const url = process.env.TEST_DATABASE_URL

if (url) {
  const pool = createPool(url, 2)
  let db: Database
  beforeAll(async () => {
    db = createDb(pool)
    await runMigrations(pool)
  })
  afterAll(() => pool.end())
  leaderboardContract("postgres", async () => new PostgresLeaderboard(db))
} else {
  describe.skip("Leaderboard contract: postgres (set TEST_DATABASE_URL)", () => {})
}
