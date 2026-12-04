import type { JobDefinition } from "@devquest/ports"
import type { Container } from "./composition-root"
import { syncDueJob, syncUserJob } from "./features/profile/sync"
import { backfillLegacyUsersJob, cleanupJob, refreshTokensJob } from "./features/platform/jobs"
import { pointsApplyJob } from "./features/points/jobs"
import { leaderboardClosePeriodJob, leaderboardRefreshJob } from "./features/leaderboard/jobs"
import { issuesAlertsJob, issuesIngestJob, issuesRefreshStateJob } from "./features/issues/jobs"
import { reposCrawlJob, reposStarHistoryJob } from "./features/repos/jobs"
import { gsocImportYearJob } from "./features/gsoc/import"
import { gsocMapOrgsJob, gsocTrackAllJob, gsocTrackUserJob } from "./features/gsoc/prep"
import { gamesDailySeedJob } from "./features/games/sessions"
import { gamesDuelTickJob } from "./features/games/duels"

/** Job catalog. Schedules are starting values from the plan; tune later. */
export const SCHEDULES: { name: string; cron: string }[] = [
  { name: "github.sync-due", cron: "*/30 * * * *" },
  { name: "github.refresh-tokens", cron: "*/30 * * * *" },
  { name: "maintenance.cleanup", cron: "17 3 * * *" },
  { name: "leaderboard.refresh", cron: "*/15 * * * *" },
  { name: "leaderboard.close-period", cron: "5 0 * * *" },
  { name: "issues.ingest", cron: "0 */2 * * *" },
  { name: "issues.refresh-state", cron: "*/20 * * * *" },
  { name: "issues.alerts", cron: "0 8 * * 1" },
  { name: "repos.crawl", cron: "30 2 * * 0" },
  { name: "repos.star-history", cron: "15 1 * * *" },
  { name: "games.daily-seed", cron: "0 0 * * *" },
  { name: "gsoc.track-all", cron: "40 4 * * *" },
  { name: "gsoc.map-orgs", cron: "0 5 * * 1" },
]

type Audit = (info: { name: string; jobId: string; attempt: number }, run: () => Promise<void>) => Promise<void>

/** Registers the catalog on whichever JobQueue adapter is wired, wrapping each handler with the job_runs audit. */
export function registerJobs(c: Container, audit: Audit) {
  const defs: JobDefinition<any>[] = [syncUserJob(c), syncDueJob(c), refreshTokensJob(c), cleanupJob(c), backfillLegacyUsersJob(c), pointsApplyJob(c), leaderboardRefreshJob(c), leaderboardClosePeriodJob(c), issuesIngestJob(c), issuesRefreshStateJob(c), issuesAlertsJob(c), reposCrawlJob(c), reposStarHistoryJob(c), gsocImportYearJob(c), gamesDailySeedJob(c), gamesDuelTickJob(c), gsocTrackUserJob(c), gsocTrackAllJob(c), gsocMapOrgsJob(c)]
  for (const def of defs) {
    c.jobs.register({ ...def, handler: (payload, ctx) => audit({ name: def.name, jobId: ctx.jobId, attempt: ctx.attempt }, () => def.handler(payload, ctx)) })
  }
}
