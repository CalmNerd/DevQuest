import { sql } from "drizzle-orm"
import { sourceHealth } from "@devquest/db"
import type { Container } from "../composition-root"

/** Runs one source and records the outcome in source_health (shown on the admin page). */
export async function withHealth<T>(c: Container, source: string, run: () => Promise<T>): Promise<T> {
  try {
    const out = await run()
    await c.db
      .insert(sourceHealth)
      .values({ source, lastOk: new Date() })
      .onConflictDoUpdate({ target: sourceHealth.source, set: { lastOk: new Date(), updatedAt: new Date() } })
    return out
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500)
    await c.db
      .insert(sourceHealth)
      .values({ source, lastError: message, lastErrorAt: new Date() })
      .onConflictDoUpdate({ target: sourceHealth.source, set: { lastError: message, lastErrorAt: new Date(), updatedAt: sql`now()` } })
    throw error
  }
}
