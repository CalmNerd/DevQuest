import crypto from "node:crypto"
import PgBoss from "pg-boss"
import pg from "pg"
import { UnknownJobError, type EnqueueOptions, type JobContext, type JobDefinition, type JobQueue } from "@devquest/ports"

export interface PgBossQueueOptions {
  connectionString: string
  /** Postgres schema pg-boss keeps its tables in. */
  schema?: string
  /** Workers polling each queue in this process. */
  workersPerQueue?: number
  pollingIntervalSeconds?: number
  log?: JobContext["log"]
}

/**
 * JobQueue on pg-boss: Postgres only, no new infrastructure.
 *
 * - Dedupe: every queue uses pg-boss's "short" policy, which allows one queued job per
 *   singleton key. Jobs without a dedupeKey get a random key, so they never collide.
 * - Per-key concurrency: an advisory lock per (job, key, slot). A job that can't get a slot
 *   is put back with a short delay instead of blocking a worker.
 */
export class PgBossJobQueue implements JobQueue {
  private readonly boss: PgBoss
  private readonly locks: pg.Pool
  private readonly defs = new Map<string, JobDefinition<any>>()
  private readonly created = new Set<string>()
  private booted: Promise<void> | null = null
  private consuming = false

  constructor(private readonly opts: PgBossQueueOptions) {
    this.boss = new PgBoss({ connectionString: opts.connectionString, schema: opts.schema ?? "pgboss", supervise: true, schedule: true })
    this.boss.on("error", (error) => (opts.log ?? console).error("pg-boss error", error))
    this.locks = new pg.Pool({ connectionString: opts.connectionString, max: 4 })
  }

  register<P>(def: JobDefinition<P>): void {
    if (this.defs.has(def.name)) throw new Error(`Job "${def.name}" registered twice`)
    this.defs.set(def.name, def)
    if (this.consuming) void this.ensureQueue(def.name).then(() => this.work(def))
  }

  async enqueue<P>(name: string, payload: P, opts: EnqueueOptions = {}): Promise<string | null> {
    const def = this.defs.get(name)
    if (!def) throw new UnknownJobError(name)
    const data = def.schema.parse(payload)
    await this.boot()
    await this.ensureQueue(name)
    const options: PgBoss.SendOptions = {
      singletonKey: opts.dedupeKey ?? crypto.randomUUID(),
      retryLimit: def.retry ? Math.max(0, def.retry.attempts - 1) : 0,
      retryBackoff: def.retry?.backoff === "exponential",
    }
    if (opts.delayMs) options.startAfter = Math.max(1, Math.ceil(opts.delayMs / 1000))
    if (opts.priority !== undefined) options.priority = Math.round(opts.priority)
    if (def.retry) options.retryDelay = Math.max(1, Math.ceil(def.retry.delayMs / 1000))
    if (def.timeoutMs) options.expireInSeconds = Math.max(1, Math.ceil(def.timeoutMs / 1000))
    return this.boss.send(name, data as object, options)
  }

  async schedule(name: string, cron: string, payload: unknown = {}): Promise<void> {
    const def = this.defs.get(name)
    if (!def) throw new UnknownJobError(name)
    await this.boot()
    await this.ensureQueue(name)
    await this.boss.schedule(name, cron, def.schema.parse(payload) as object, { tz: "UTC" })
  }

  async start(): Promise<void> {
    await this.boot()
    this.consuming = true
    for (const def of this.defs.values()) {
      await this.ensureQueue(def.name)
      await this.work(def)
    }
  }

  async stop(): Promise<void> {
    this.consuming = false
    if (this.booted) await this.boss.stop({ graceful: true, wait: true, timeout: 10_000 }).catch(() => {})
    await this.locks.end().catch(() => {})
  }

  private boot(): Promise<void> {
    this.booted ??= this.boss.start().then(() => undefined)
    return this.booted
  }

  private async ensureQueue(name: string) {
    if (this.created.has(name)) return
    if (!(await this.boss.getQueue(name))) await this.boss.createQueue(name, { name, policy: "short" })
    this.created.add(name)
  }

  private async work(def: JobDefinition<any>) {
    const workers = this.opts.workersPerQueue ?? 2
    for (let i = 0; i < workers; i++) {
      await this.boss.work(
        def.name,
        { includeMetadata: true, batchSize: 1, pollingIntervalSeconds: this.opts.pollingIntervalSeconds ?? 0.5 },
        async ([job]: PgBoss.JobWithMetadata<object>[]) => this.runJob(def, job),
      )
    }
  }

  private async runJob(def: JobDefinition<any>, job: PgBoss.JobWithMetadata<object>) {
    const payload = def.schema.parse(job.data)
    const attempt = job.retryCount + 1
    const ctx: JobContext = {
      jobId: job.id,
      attempt,
      enqueue: (name, p, o) => this.enqueue(name, p, o),
      log: this.opts.log ?? console,
    }
    const wrapped = () => def.handler(payload, ctx)

    if (!def.concurrency) return wrapped()

    const key = def.concurrency.key ? def.concurrency.key(payload) : "*"
    const client = await this.locks.connect()
    let held: string | null = null
    try {
      for (let slot = 0; slot < def.concurrency.limit && !held; slot++) {
        const lockKey = `${def.name}:${key}:${slot}`
        const res = await client.query<{ ok: boolean }>("select pg_try_advisory_lock(hashtextextended($1, 0)) as ok", [lockKey])
        if (res.rows[0].ok) held = lockKey
      }
      if (!held) {
        // All slots busy for this key: put the job back shortly rather than block a worker.
        await this.boss.send(def.name, job.data, { singletonKey: crypto.randomUUID(), startAfter: 1, priority: job.priority ?? 0, retryLimit: job.retryLimit })
        return
      }
      await wrapped()
    } finally {
      if (held) await client.query("select pg_advisory_unlock(hashtextextended($1, 0))", [held]).catch(() => {})
      client.release()
    }
  }
}
