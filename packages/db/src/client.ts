import pg from "pg"
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres"
import * as schema from "./schema"

export type Database = NodePgDatabase<typeof schema>

export function createPool(databaseUrl: string, max = 10): pg.Pool {
  return new pg.Pool({ connectionString: databaseUrl, max })
}

export function createDb(pool: pg.Pool): Database {
  return drizzle(pool, { schema })
}
