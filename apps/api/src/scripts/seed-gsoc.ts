import { loadBackendEnvOrExit } from "@devquest/config"
import { MemoryJobQueue } from "@devquest/jobs-memory"
import { buildContainer } from "../composition-root"
import { availableYearFiles, importGsocYear, readYearFile } from "../features/gsoc/import"

/**
 * One-time seed: imports every gsoc_<year>.json in GSOC_DATA_DIR into Postgres.
 *   pnpm --filter @devquest/api seed:gsoc
 * Re-running is safe; later years go through the gsoc.import-year job.
 */
const env = loadBackendEnvOrExit()
const c = buildContainer(env, { jobs: new MemoryJobQueue() })
const years = await availableYearFiles(env.GSOC_DATA_DIR)
if (!years.length) {
  console.error(`No gsoc_<year>.json files in ${env.GSOC_DATA_DIR}`)
  process.exit(1)
}
for (const year of years) {
  const started = Date.now()
  const r = await importGsocYear(c, await readYearFile(env.GSOC_DATA_DIR, year))
  console.log(`${year}: ${r.orgs} orgs, ${r.projects} projects (${Date.now() - started} ms)`)
}
await c.pool.end()
