import pg from "pg"
import { describe } from "vitest"
import { realtimeContract } from "@devquest/ports/testing"
import { PostgresRealtime } from "../src"

const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)("postgres realtime", () => {
  realtimeContract("postgres (two processes' worth of handles)", async () => {
    const pool = new pg.Pool({ connectionString: url })
    const a = new PostgresRealtime({ connectionString: url!, pool })
    const b = new PostgresRealtime({ connectionString: url!, pool })
    return {
      a,
      b,
      cleanup: async () => {
        await a.close()
        await b.close()
        await pool.end()
      },
    }
  })
})
