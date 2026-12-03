import crypto from "node:crypto"
import { UnknownJobError, type EnqueueOptions, type JobContext, type JobDefinition, type JobQueue } from "@devquest/ports"

interface Pending {
  id: string
  name: string
  payload: unknown
  attempt: number
  runAt: number
  dedupeKey?: string
  priority: number
}

/**
 * In-process JobQueue for tests and local development. Same semantics as the real adapters
 * (validation, retry, dedupe, per-key concurrency); schedules are recorded but cron is not run.
 */
export class MemoryJobQueue implements JobQueue {
  private readonly defs = new Map<string, JobDefinition<any>>()
  private readonly queue: Pending[] = []
  private readonly active = new Map<string, number>()
  readonly schedules: { name: string; cron: string; payload: unknown }[] = []
  private timer: NodeJS.Timeout | null = null
  private running = false

  constructor(private readonly opts: { log?: JobContext["log"]; tickMs?: number } = {}) {}

  register<P>(def: JobDefinition<P>): void {
    if (this.defs.has(def.name)) throw new Error(`Job "${def.name}" registered twice`)
    this.defs.set(def.name, def)
  }

  async enqueue<P>(name: string, payload: P, opts: EnqueueOptions = {}): Promise<string | null> {
    const def = this.defs.get(name)
    if (!def) throw new UnknownJobError(name)
    const data = def.schema.parse(payload)
    if (opts.dedupeKey && this.queue.some((p) => p.name === name && p.dedupeKey === opts.dedupeKey)) return null
    const id = crypto.randomUUID()
    this.queue.push({ id, name, payload: data, attempt: 1, runAt: Date.now() + (opts.delayMs ?? 0), dedupeKey: opts.dedupeKey, priority: opts.priority ?? 0 })
    return id
  }

  async schedule(name: string, cron: string, payload: unknown = {}): Promise<void> {
    const def = this.defs.get(name)
    if (!def) throw new UnknownJobError(name)
    this.schedules.push({ name, cron, payload: def.schema.parse(payload) })
  }

  async start(): Promise<void> {
    this.running = true
    this.timer = setInterval(() => this.tick(), this.opts.tickMs ?? 10)
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.timer) clearInterval(this.timer)
  }

  /** Runs everything due now and waits for it (handy in tests without timers). */
  async drain(): Promise<void> {
    while (this.queue.some((p) => p.runAt <= Date.now())) await Promise.all(this.tick())
  }

  private tick(): Promise<void>[] {
    const now = Date.now()
    const runs: Promise<void>[] = []
    const due = this.queue.filter((p) => p.runAt <= now).sort((a, b) => b.priority - a.priority)
    for (const job of due) {
      const def = this.defs.get(job.name)!
      const slotKey = def.concurrency ? `${job.name}:${def.concurrency.key ? def.concurrency.key(job.payload) : "*"}` : null
      if (slotKey && (this.active.get(slotKey) ?? 0) >= def.concurrency!.limit) continue
      this.queue.splice(this.queue.indexOf(job), 1)
      if (slotKey) this.active.set(slotKey, (this.active.get(slotKey) ?? 0) + 1)
      runs.push(this.run(def, job).finally(() => slotKey && this.active.set(slotKey, this.active.get(slotKey)! - 1)))
    }
    return runs
  }

  private async run(def: JobDefinition<any>, job: Pending) {
    const ctx: JobContext = { jobId: job.id, attempt: job.attempt, enqueue: (n, p, o) => this.enqueue(n, p, o), log: this.opts.log ?? console }
    try {
      await def.handler(job.payload, ctx)
    } catch (error) {
      const max = def.retry?.attempts ?? 1
      if (job.attempt < max) {
        const base = def.retry?.delayMs ?? 0
        const delay = def.retry?.backoff === "exponential" ? base * 2 ** (job.attempt - 1) : base
        this.queue.push({ ...job, attempt: job.attempt + 1, runAt: Date.now() + delay })
      } else {
        ctx.log.error(`Job ${def.name} failed after ${job.attempt} attempt(s)`, error)
      }
    }
  }
}
