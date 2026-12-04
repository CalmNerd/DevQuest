import { loadBackendEnvOrExit } from "@devquest/config"
import { buildContainer } from "./composition-root"
import { SCHEDULES } from "./jobs"

/** Worker entry point: consumes jobs and owns the schedules. Same image as the API, separate process. */
export async function runWorker() {
  process.env.DQ_PROCESS ??= "worker"
  const env = loadBackendEnvOrExit()
  const c = buildContainer(env)
  for (const s of SCHEDULES) await c.jobs.schedule(s.name, s.cron, {})
  await c.jobs.start()
  c.log.info(`Worker started (jobs driver: ${env.JOBS_DRIVER})`)

  const shutdown = async () => {
    await c.jobs.stop()
    await c.realtime.close?.()
    await c.pool.end()
    process.exit(0)
  }
  process.on("SIGTERM", shutdown)
  process.on("SIGINT", shutdown)
}

if (import.meta.url === `file://${process.argv[1]}`) void runWorker()
