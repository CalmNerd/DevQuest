import { describe } from "vitest"
import pg from "pg"
import { jobQueueContract } from "@devquest/ports/testing"
import { PgBossJobQueue } from "../src/index"

const url = process.env.TEST_DATABASE_URL

if (url) {
  jobQueueContract(
    "pg-boss",
    async () => {
      // Fresh pg-boss schema per test so queues and jobs don't leak between cases.
      const schema = `pgboss_test_${Math.random().toString(36).slice(2, 8)}`
      return new PgBossJobQueue({ connectionString: url, schema, pollingIntervalSeconds: 0.5, log: { info() {}, warn() {}, error() {} } })
    },
    { timeoutMs: 20000 },
  )
} else {
  describe.skip("JobQueue contract: pg-boss (set TEST_DATABASE_URL)", () => {})
}
void pg
