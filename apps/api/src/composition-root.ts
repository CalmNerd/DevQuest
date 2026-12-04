import * as Sentry from "@sentry/node"
import type pg from "pg"
import { jobRuns, createDb, createPool, type Database } from "@devquest/db"
import type { BackendEnv } from "@devquest/config"
import type { Cache, Flags, IssueSource, IssueStateReader, JobQueue, Leaderboard, RateLimiter, Realtime, RepoSource, RepoStatsReader } from "@devquest/ports"
import { TokenBroker, TokenCipher } from "@devquest/github"
import { MemoryCache } from "@devquest/cache-memory"
import { UpstashCache } from "@devquest/cache-upstash"
import { DbFlags } from "@devquest/flags-db"
import { MemoryFlags } from "@devquest/flags-memory"
import { MemoryJobQueue } from "@devquest/jobs-memory"
import { PgBossJobQueue } from "@devquest/jobs-pgboss"
import { PostgresLeaderboard } from "@devquest/leaderboard-postgres"
import { MemoryLeaderboard } from "@devquest/leaderboard-memory"
import { MemoryRealtime } from "@devquest/realtime-memory"
import { PostgresRealtime } from "@devquest/realtime-postgres"
import { eq } from "drizzle-orm"
import { GitHubIssueStateReader, GitHubLabelIssueSource, GitHubRepoSource, GitHubRepoStatsReader, type ClientFactory } from "@devquest/discovery-github"
import { AlgoraIssueSource } from "@devquest/issues-algora"
import { createLogger, type Logger } from "./logger"
import { dbTokenStore } from "./token-store"
import { registerJobs } from "./jobs"
import { PostgresRateLimiter } from "./rate-limiter"

/**
 * The only place adapters are wired to ports. Feature code receives a Container and talks
 * to interfaces; switching a vendor is a *_DRIVER env change.
 */
export interface Container {
  env: BackendEnv
  log: Logger
  pool: pg.Pool
  db: Database
  jobs: JobQueue
  cache: Cache
  flags: Flags
  leaderboard: Leaderboard
  cipher: TokenCipher
  broker: TokenBroker
  /** fetch used for GitHub OAuth and REST/GraphQL; replaced in tests. */
  fetch: typeof fetch
  discovery: Discovery
  /** Pub/sub for live features (duels). */
  realtime: Realtime
  /** Limits public lookups that reach GitHub. */
  rateLimiter: RateLimiter
}

/** Discovery adapters (phase 3): one per source. Crawls run on the app's public installations. */
export interface Discovery {
  issueSources: IssueSource[]
  issueState: IssueStateReader
  repoSource: RepoSource
  repoStats: RepoStatsReader
}

export interface ContainerOverrides {
  fetch?: typeof fetch
  jobs?: JobQueue
  discovery?: Partial<Discovery>
  realtime?: Realtime
}

export function buildContainer(env: BackendEnv, overrides: ContainerOverrides = {}): Container {
  const log = createLogger(env.LOG_LEVEL)
  if (env.SENTRY_DSN) Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV, serverName: process.env.DQ_PROCESS ?? "api" })

  const pool = createPool(env.DATABASE_URL)
  const db = createDb(pool)
  const fetchImpl = overrides.fetch ?? fetch

  // Every job run is recorded in job_runs and visible on the admin page.
  const audit = async (info: { name: string; jobId: string; attempt: number }, run: () => Promise<void>) => {
    const started = Date.now()
    const [row] = await db.insert(jobRuns).values({ job: info.name, jobId: info.jobId, attempt: info.attempt, status: "running" }).returning({ id: jobRuns.id })
    try {
      await run()
      await db.update(jobRuns).set({ status: "succeeded", finishedAt: new Date(), durationMs: Date.now() - started }).where(eq(jobRuns.id, row.id))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await db.update(jobRuns).set({ status: "failed", finishedAt: new Date(), durationMs: Date.now() - started, error: message.slice(0, 2000) }).where(eq(jobRuns.id, row.id))
      log.error({ job: info.name, jobId: info.jobId, err: message }, "job failed")
      Sentry.captureException(error)
      throw error
    }
  }

  const jobLog = { info: (m: string) => log.info(m), warn: (m: string) => log.warn(m), error: (m: string, e?: unknown) => log.error({ err: e }, m) }
  const jobs: JobQueue =
    overrides.jobs ??
    (env.JOBS_DRIVER === "pgboss"
      ? new PgBossJobQueue({ connectionString: env.DATABASE_URL, log: jobLog })
      : new MemoryJobQueue({ log: jobLog }))

  const cache: Cache =
    env.CACHE_DRIVER === "upstash" ? new UpstashCache({ url: env.UPSTASH_REDIS_REST_URL!, token: env.UPSTASH_REDIS_REST_TOKEN! }) : new MemoryCache()
  const flags: Flags = env.FLAGS_DRIVER === "db" ? new DbFlags(db) : new MemoryFlags({ profile: true })
  const leaderboard: Leaderboard = env.LEADERBOARD_DRIVER === "postgres" ? new PostgresLeaderboard(db) : new MemoryLeaderboard()

  const cipher = new TokenCipher(env.TOKEN_KEYS)
  const broker = new TokenBroker({
    cipher,
    store: dbTokenStore(db),
    oauth: { clientId: env.GITHUB_APP_CLIENT_ID, clientSecret: env.GITHUB_APP_CLIENT_SECRET },
    cache,
    fetch: fetchImpl,
    app:
      env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY
        ? { appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n"), publicInstallations: env.GITHUB_APP_PUBLIC_INSTALLATIONS.map(Number) }
        : undefined,
    publicTokens: env.GITHUB_TOKEN,
    onBudget: (s) => log.debug({ githubBudget: s }, "github budget"),
    log: { warn: (m: string) => log.warn(m), error: (m: string) => log.error(m) },
  })

  const appClient: ClientFactory = async () => (await broker.githubFor({ kind: "app-public" })) as unknown as Awaited<ReturnType<ClientFactory>>
  const discovery: Discovery = {
    issueSources: overrides.discovery?.issueSources ?? [
      new GitHubLabelIssueSource(appClient),
      ...(env.ALGORA_ORGS.length ? [new AlgoraIssueSource({ orgs: env.ALGORA_ORGS, fetch: fetchImpl })] : []),
    ],
    issueState: overrides.discovery?.issueState ?? new GitHubIssueStateReader(appClient),
    repoSource: overrides.discovery?.repoSource ?? new GitHubRepoSource(appClient),
    repoStats: overrides.discovery?.repoStats ?? new GitHubRepoStatsReader(appClient),
  }

  const realtime: Realtime =
    overrides.realtime ??
    (env.REALTIME_DRIVER === "postgres"
      ? new PostgresRealtime({ connectionString: env.DATABASE_URL, pool, log: { warn: (m: string) => log.warn(m) } })
      : new MemoryRealtime())

  const container: Container = { env, log, pool, db, jobs, cache, flags, leaderboard, cipher, broker, fetch: fetchImpl, discovery, realtime, rateLimiter: new PostgresRateLimiter(db) }
  registerJobs(container, audit)
  return container
}

export { createApp } from "./http/app"
