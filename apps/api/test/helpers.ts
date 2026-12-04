import { sql } from "drizzle-orm"
import { parseBackendEnv } from "@devquest/config"
import { runMigrations } from "@devquest/db"
import { MemoryJobQueue } from "@devquest/jobs-memory"
import { buildContainer, createApp, type Container, type ContainerOverrides } from "../src/composition-root"

export const TEST_DB = process.env.TEST_DATABASE_URL
export const WEB = "http://localhost:3000"

export type FakeRoute = (url: URL, init: RequestInit | undefined) => Response | Promise<Response> | undefined

/** fetch double that answers GitHub endpoints from a list of handlers and fails loudly otherwise. */
export function fakeFetch(...handlers: FakeRoute[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
    const req = input instanceof Request ? { method: input.method, headers: input.headers, body: await input.clone().text() } : init
    for (const h of handlers) {
      const res = await h(url, req as RequestInit)
      if (res) return res
    }
    throw new Error(`Unexpected fetch ${url}`)
  }) as typeof fetch
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

export async function setup(fetchImpl: typeof fetch = fakeFetch(), env: Record<string, string> = {}, discovery: ContainerOverrides["discovery"] = {}) {
  const config = parseBackendEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "fatal",
    DATABASE_URL: TEST_DB!,
    WEB_ORIGIN: WEB,
    SESSION_SECRET: "s".repeat(40),
    TOKEN_KEYS: `1:${"c".repeat(64)}`,
    GITHUB_APP_CLIENT_ID: "Iv1.test",
    GITHUB_APP_CLIENT_SECRET: "secret",
    ADMIN_GITHUB_IDS: "1",
    JOBS_DRIVER: "memory",
    FLAGS_DRIVER: "db",
    REALTIME_DRIVER: "memory",
    ...env,
  })
  const jobs = new MemoryJobQueue({ log: { info() {}, warn() {}, error() {} } })
  const c: Container = buildContainer(config, { fetch: fetchImpl, jobs, discovery })
  await runMigrations(c.pool)
  await c.db.execute(sql`truncate dq.users, dq.job_runs, dq.daily_seeds, dq.lb_archive, dq.gsoc_orgs, dq.repos, dq.issues, dq.source_health, dq.rate_limits cascade`)
  await c.db.execute(sql`delete from dq.lb_entries where period_key not like 'contract-%'`)
  const app = createApp(c)
  return { c, app, jobs }
}

/** Cookie header value from a response's Set-Cookie headers. */
export function cookiesFrom(res: Response): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";")
    const i = pair.indexOf("=")
    out[pair.slice(0, i)] = pair.slice(i + 1)
  }
  return out
}

export const cookieHeader = (cookies: Record<string, string>) => Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ")
