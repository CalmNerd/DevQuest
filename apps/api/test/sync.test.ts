import { afterEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { contributionDays, githubAccounts, profileSnapshots, profileStatHistory, syncState, users } from "@devquest/db"
import { fakeFetch, json, setup, TEST_DB } from "./helpers"
import type { Container } from "../src/composition-root"

const today = new Date().toISOString().slice(0, 10)
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
const year = new Date().getUTCFullYear()

const graphql = fakeFetch((url, init) => {
  if (url.pathname !== "/graphql") return undefined
  const { query } = JSON.parse(String(init!.body))
  if (query.includes("query Profile")) {
    return json({
      data: {
        viewer: {
          databaseId: 1, login: "octo", name: "Octo", avatarUrl: "a", bio: null, location: "Earth", company: null, websiteUrl: null, twitterUsername: null,
          createdAt: "2015-01-01T00:00:00Z",
          followers: { totalCount: 12 },
          repositories: { totalCount: 2, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
            { stargazerCount: 5, forkCount: 1, languages: { edges: [{ size: 100, node: { name: "TypeScript" } }] } },
            { stargazerCount: 3, forkCount: 0, languages: { edges: [{ size: 50, node: { name: "Go" } }] } },
          ] },
          contributionsCollection: { contributionYears: [year] },
        },
      },
    })
  }
  return json({
    data: { viewer: { contributionsCollection: {
      totalPullRequestContributions: 4, totalPullRequestReviewContributions: 2, totalIssueContributions: 1, restrictedContributionsCount: 0,
      contributionCalendar: { weeks: [{ contributionDays: [{ date: yesterday, contributionCount: 3 }, { date: today, contributionCount: 2 }] }] },
    } } },
  })
})

describe.skipIf(!TEST_DB)("github.sync-user", () => {
  let c: Container
  afterEach(async () => {
    await c?.pool.end()
  })

  async function seedUser() {
    const [u] = await c.db.insert(users).values({ githubId: 1, login: "octo" }).returning()
    await c.broker.storeTokens(u.id, { accessToken: "ghu_x", refreshToken: null, expiresAt: null, refreshExpiresAt: null })
    return u
  }

  it("syncs the profile and contribution calendar into snapshots", async () => {
    const s = await setup(graphql)
    c = s.c
    const u = await seedUser()
    await s.jobs.enqueue("github.sync-user", { userId: u.id })
    await s.jobs.drain()

    const days = await c.db.select().from(contributionDays).where(eq(contributionDays.userId, u.id))
    expect(days.map((d) => [d.date, d.count]).sort()).toEqual([[today, 2], [yesterday, 3]].sort())
    const [snap] = await c.db.select().from(profileSnapshots).where(eq(profileSnapshots.userId, u.id))
    expect(snap.stars).toBe(8)
    expect(snap.followers).toBe(12)
    expect(snap.stats.currentStreak).toBe(2)
    expect(snap.stats.pullRequests).toBe(4)
    expect(snap.topLanguages[0].name).toBe("TypeScript")
    const history = await c.db.select().from(profileStatHistory).where(eq(profileStatHistory.userId, u.id))
    expect(history.map((h) => [h.date, h.stars, h.followers])).toEqual([[today, 8, 12]])
    const [state] = await c.db.select().from(syncState).where(eq(syncState.userId, u.id))
    expect(state.lastFullSync).not.toBeNull()

    const pub = await s.app.request("/v1/users/OCTO")
    expect(pub.status).toBe(200)
    expect(((await pub.json()) as { profile: { stars: number } }).profile.stars).toBe(8)
    expect(pub.headers.get("cache-control")).toContain("s-maxage")
  })

  it("marks needs_reauth on a 401 instead of falling back", async () => {
    const s = await setup(fakeFetch((url) => (url.pathname === "/graphql" ? json({ message: "Bad credentials" }, 401) : undefined)))
    c = s.c
    const u = await seedUser()
    await s.jobs.enqueue("github.sync-user", { userId: u.id })
    await s.jobs.drain()
    const [acct] = await c.db.select().from(githubAccounts).where(eq(githubAccounts.userId, u.id))
    expect(acct.status).toBe("needs_reauth")
    const [state] = await c.db.select().from(syncState).where(eq(syncState.userId, u.id))
    expect(state.error).toBe("needs_reauth")
  })

  it("records each run in job_runs", async () => {
    const s = await setup(graphql)
    c = s.c
    const u = await seedUser()
    await s.jobs.enqueue("github.sync-user", { userId: u.id })
    await s.jobs.drain()
    const admin = await s.app.request("/v1/features")
    expect(admin.status).toBe(200)
    const runs = await c.db.query.jobRuns.findMany()
    // The sync chains points.apply when it finishes.
    expect(runs.map((r) => [r.job, r.status]).sort()).toEqual([["github.sync-user", "succeeded"], ["points.apply", "succeeded"]])
  })

  it("sync-due fans out to users who haven't synced in 24h", async () => {
    const s = await setup(graphql)
    c = s.c
    await seedUser()
    await s.jobs.enqueue("github.sync-due", {})
    await s.jobs.drain()
    expect(await c.db.select().from(profileSnapshots)).toHaveLength(1)
  })
})

describe.skipIf(!TEST_DB)("job driver switch", () => {
  it("builds the pg-boss adapter from JOBS_DRIVER", async () => {
    const { parseBackendEnv } = await import("@devquest/config")
    const { buildContainer } = await import("../src/composition-root")
    const { PgBossJobQueue } = await import("@devquest/jobs-pgboss")
    const { MemoryJobQueue } = await import("@devquest/jobs-memory")
    const base = { DATABASE_URL: TEST_DB!, WEB_ORIGIN: "http://localhost:3000", SESSION_SECRET: "s".repeat(40), TOKEN_KEYS: `1:${"c".repeat(64)}`, GITHUB_APP_CLIENT_ID: "x", GITHUB_APP_CLIENT_SECRET: "y", LOG_LEVEL: "fatal" }
    const a = buildContainer(parseBackendEnv({ ...base, JOBS_DRIVER: "pgboss" }))
    const b = buildContainer(parseBackendEnv({ ...base, JOBS_DRIVER: "memory" }))
    expect(a.jobs).toBeInstanceOf(PgBossJobQueue)
    expect(b.jobs).toBeInstanceOf(MemoryJobQueue)
    await Promise.all([a.jobs.stop(), a.pool.end(), b.pool.end()])
  })
})
