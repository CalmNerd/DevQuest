import path from "node:path"
import { fileURLToPath } from "node:url"
import type pg from "pg"
import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"

export const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../migrations")

/**
 * Runs committed migrations under an advisory lock, so parallel processes (several API
 * instances on deploy, parallel test files) don't race. Used as a release step before the
 * API starts, and by tests.
 */
export async function runMigrations(pool: pg.Pool): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query("select pg_advisory_lock(hashtextextended('devquest:migrations', 0))")
    await migrate(drizzle(client), { migrationsFolder, migrationsSchema: "dq", migrationsTable: "__migrations" })
  } finally {
    await client.query("select pg_advisory_unlock(hashtextextended('devquest:migrations', 0))").catch(() => {})
    client.release()
  }
}
