import type { JobDefinition } from "@devquest/ports"
import type { Container } from "./composition-root"
import { syncDueJob, syncUserJob } from "./features/profile/sync"
import { backfillLegacyUsersJob, cleanupJob, refreshTokensJob } from "./features/platform/jobs"

/** Job catalog. Schedules are starting values from the plan; tune later. */
export const SCHEDULES: { name: string; cron: string }[] = [
  { name: "github.sync-due", cron: "*/30 * * * *" },
  { name: "github.refresh-tokens", cron: "*/30 * * * *" },
  { name: "maintenance.cleanup", cron: "17 3 * * *" },
]

type Audit = (info: { name: string; jobId: string; attempt: number }, run: () => Promise<void>) => Promise<void>

/** Registers the catalog on whichever JobQueue adapter is wired, wrapping each handler with the job_runs audit. */
export function registerJobs(c: Container, audit: Audit) {
  const defs: JobDefinition<any>[] = [syncUserJob(c), syncDueJob(c), refreshTokensJob(c), cleanupJob(c), backfillLegacyUsersJob(c)]
  for (const def of defs) {
    c.jobs.register({ ...def, handler: (payload, ctx) => audit({ name: def.name, jobId: ctx.jobId, attempt: ctx.attempt }, () => def.handler(payload, ctx)) })
  }
}
