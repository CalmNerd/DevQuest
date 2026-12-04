import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { z } from "zod"
import type { JobQueue } from "../jobs"
import { waitFor } from "./wait"

/**
 * Every JobQueue adapter must pass this suite: enqueue, validation, retry, dedupe,
 * schedule and per-key concurrency.
 */
export function jobQueueContract(name: string, factory: () => Promise<JobQueue>, opts: { timeoutMs?: number } = {}) {
  const timeout = opts.timeoutMs ?? 15000

  describe(`JobQueue contract: ${name}`, () => {
    let queue: JobQueue
    beforeEach(async () => {
      queue = await factory()
    })
    afterEach(async () => {
      await queue.stop()
    })

    it("runs an enqueued job with its payload", async () => {
      const seen: number[] = []
      queue.register({ name: "contract.echo", schema: z.object({ n: z.number() }), handler: async (p) => void seen.push(p.n) })
      await queue.start()
      await queue.enqueue("contract.echo", { n: 7 })
      await waitFor(() => seen.length === 1, timeout)
      expect(seen).toEqual([7])
    }, timeout + 5000)

    it("rejects a payload that fails the schema at enqueue time", async () => {
      queue.register({ name: "contract.strict", schema: z.object({ n: z.number() }), handler: async () => {} })
      await queue.start()
      await expect(queue.enqueue("contract.strict", { n: "nope" } as never)).rejects.toThrow()
    })

    it("rejects unknown job names", async () => {
      await queue.start()
      await expect(queue.enqueue("contract.missing", {})).rejects.toThrow(/not registered/)
    })

    it("retries a failing job", async () => {
      let attempts = 0
      queue.register({
        name: "contract.flaky",
        schema: z.object({}),
        retry: { attempts: 2, backoff: "fixed", delayMs: 1 },
        handler: async () => {
          attempts++
          if (attempts < 2) throw new Error("first try fails")
        },
      })
      await queue.start()
      await queue.enqueue("contract.flaky", {})
      await waitFor(() => attempts >= 2, timeout)
      expect(attempts).toBe(2)
    }, timeout + 5000)

    it("dedupes by key while a job is pending", async () => {
      let runs = 0
      queue.register({ name: "contract.dedupe", schema: z.object({}), handler: async () => void runs++ })
      const a = await queue.enqueue("contract.dedupe", {}, { dedupeKey: "same", delayMs: 60_000 })
      const b = await queue.enqueue("contract.dedupe", {}, { dedupeKey: "same", delayMs: 60_000 })
      expect(a).not.toBeNull()
      expect(b).toBeNull()
    })

    it("accepts a cron schedule", async () => {
      queue.register({ name: "contract.cron", schema: z.object({}).passthrough(), handler: async () => {} })
      await expect(queue.schedule("contract.cron", "*/15 * * * *", {})).resolves.toBeUndefined()
    })

    it("limits concurrency per key", async () => {
      let active = 0
      let maxActive = 0
      let done = 0
      queue.register({
        name: "contract.serial",
        schema: z.object({ user: z.string(), i: z.number() }),
        concurrency: { key: (p) => p.user, limit: 1 },
        handler: async () => {
          active++
          maxActive = Math.max(maxActive, active)
          await new Promise((r) => setTimeout(r, 50))
          active--
          done++
        },
      })
      await queue.start()
      await Promise.all([0, 1, 2].map((i) => queue.enqueue("contract.serial", { user: "u1", i })))
      await waitFor(() => done === 3, timeout)
      expect(maxActive).toBe(1)
    }, timeout + 5000)
  })
}
