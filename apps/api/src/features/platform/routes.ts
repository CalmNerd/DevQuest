import type { Hono } from "hono"
import { desc } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { jobRuns } from "@devquest/db"
import { UnknownJobError } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { ApiError } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { SCHEDULES } from "../../jobs"

/** Feature modules known to this build. Flags decide which are on; the web nav follows. */
export const FEATURES = ["profile", "leaderboard", "issues", "repos", "gsoc", "cards", "games"] as const

/** Jobs an admin may trigger by hand. */
const MANUAL_JOBS = ["github.sync-due", "github.refresh-tokens", "maintenance.cleanup", "backfill.legacy-users", "leaderboard.refresh", "leaderboard.close-period", "issues.ingest", "issues.refresh-state", "issues.alerts", "repos.crawl", "repos.star-history", "gsoc.import-year", "games.daily-seed", "gsoc.track-all", "gsoc.map-orgs"]

export function platformRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.features, async ({ ctx }) => {
    const all = await c.flags.list()
    const enabled = new Map(all.map((f) => [f.key, f.enabled]))
    ctx.header("Cache-Control", "public, s-maxage=60")
    return { features: FEATURES.map((key) => ({ key, enabled: enabled.get(key) ?? false })) }
  })

  mount(app, c, routes.adminJobs, async () => {
    const runs = await c.db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(100)
    return {
      jobs: [...new Set([...MANUAL_JOBS, ...SCHEDULES.map((s) => s.name)])],
      runs: runs.map((r) => ({ id: r.id, job: r.job, status: r.status, attempt: r.attempt, startedAt: r.startedAt.toISOString(), durationMs: r.durationMs, error: r.error })),
    }
  })

  mount(app, c, routes.adminRunJob, async ({ params, body }) => {
    if (!MANUAL_JOBS.includes(params.name)) throw new ApiError(400, "bad_request", "This job can't be run by hand")
    try {
      return { jobId: await c.jobs.enqueue(params.name, body ?? {}) }
    } catch (error) {
      if (error instanceof UnknownJobError) throw new ApiError(404, "not_found", error.message)
      throw error
    }
  })

  mount(app, c, routes.adminFlags, async () => ({ flags: await c.flags.list() }))

  mount(app, c, routes.adminSetFlag, async ({ body }) => {
    await c.flags.set(body.key, body.enabled)
    return { ok: true as const }
  })
}
