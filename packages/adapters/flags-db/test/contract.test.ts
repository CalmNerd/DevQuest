import { afterAll, beforeAll, describe } from "vitest"
import { flagsContract } from "@devquest/ports/testing"
import { createDb, createPool, runMigrations, type Database } from "@devquest/db"
import { DbFlags } from "../src/index"

const url = process.env.TEST_DATABASE_URL

if (url) {
  const pool = createPool(url, 2)
  let db: Database
  beforeAll(async () => {
    db = createDb(pool)
    await runMigrations(pool)
  })
  afterAll(() => pool.end())
  flagsContract("db", async () => new DbFlags(db, { env: {}, cacheMs: 0 }))
} else {
  describe.skip("Flags contract: db (set TEST_DATABASE_URL)", () => {})
}
