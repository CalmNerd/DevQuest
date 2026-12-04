import { serve } from "@hono/node-server"
import { loadBackendEnvOrExit } from "@devquest/config"
import { buildContainer, createApp } from "./composition-root"

/** API entry point: HTTP only. It enqueues jobs but never consumes them. */
process.env.DQ_PROCESS ??= "api"
const env = loadBackendEnvOrExit()
const container = buildContainer(env)
const app = createApp(container)

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => container.log.info(`API listening on :${info.port}`))

async function shutdown() {
  server.close()
  await container.jobs.stop()
  await container.realtime.close?.()
  await container.pool.end()
  process.exit(0)
}
process.on("SIGTERM", shutdown)
process.on("SIGINT", shutdown)
