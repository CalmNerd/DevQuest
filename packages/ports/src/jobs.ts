import type { ZodType } from "zod"

/**
 * Job queue port. Shaped around what pg-boss, Inngest, Trigger.dev and BullMQ can all do;
 * vendor-only features are deliberately not exposed. Long workflows are chains of small
 * idempotent jobs.
 */
export interface JobContext {
  jobId: string
  attempt: number
  /** Enqueue a follow-up job (fan-out, chaining). */
  enqueue<P>(name: string, payload: P, opts?: EnqueueOptions): Promise<string | null>
  log: Pick<Console, "info" | "warn" | "error">
}

export interface JobDefinition<P = unknown> {
  name: string // 'github.sync-user'
  schema: ZodType<P> // validated on enqueue and on run
  handler: (payload: P, ctx: JobContext) => Promise<void>
  retry?: { attempts: number; backoff: "exponential" | "fixed"; delayMs: number }
  /** e.g. one sync per user: { key: p => p.userId, limit: 1 } */
  concurrency?: { key?: (p: P) => string; limit: number }
  timeoutMs?: number
}

export interface EnqueueOptions {
  delayMs?: number
  /** At most one queued/active job per dedupe key. A duplicate enqueue returns null. */
  dedupeKey?: string
  priority?: number
}

export interface JobQueue {
  register<P>(def: JobDefinition<P>): void
  enqueue<P>(name: string, payload: P, opts?: EnqueueOptions): Promise<string | null>
  schedule(name: string, cron: string, payload?: unknown): Promise<void>
  /** Begin consuming (worker only). Push-based vendors make this a no-op. */
  start(): Promise<void>
  stop(): Promise<void>
}

export class UnknownJobError extends Error {
  constructor(name: string) {
    super(`Job "${name}" is not registered`)
  }
}
