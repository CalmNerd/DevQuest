import { afterEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { contributionDays, profileSnapshots, users } from "@devquest/db"
import { fakeFetch, json, setup, TEST_DB } from "./helpers"
import type { Container } from "../src/composition-root"

const year = new Date().getUTCFullYear()
const today = new Date().toISOString().slice(0, 10)

/** A fake GitHub with two users and an org, counting calls. */
function github() {
  const calls = { rest: 0, graphql: 0, auth: [] as string[] }
  const people: Record<string, number> = { alice: 101, bob: 102 }
  const fetchImpl = fakeFetch((url, init) => {
    calls.auth.push(new Headers(init?.headers).get("authorization") ?? "")
    const m = url.pathname.match(/^\/users\/([^/]+)$/)
    if (m) {
      calls.rest++
      const login = m[1].toLowerCase()
      if (login === "acme") return json({ id: 900, login: "acme", type: "Organization", avatar_url: "o" })
      if (!people[login]) return json({ message: "Not Found" }, 404)
      return json({ id: people[login], login, name: login.toUpperCase(), type: "User", avatar_url: "a", location: "Earth" })
    }
    if (url.pathname !== "/graphql") return undefined
    calls.graphql++
    const { query, variables } = JSON.parse(String(init!.body))
    expect(query).toContain("user(login: $login)")
    const login = String(variables.login).toLowerCase()
    if (query.includes("query Profile")) {
      return json({
        data: {
          viewer: {
            databaseId: people[login], login, name: login.toUpperCase(), avatarUrl: "a", bio: null, location: "Earth", company: null, websiteUrl: null, twitterUsername: null,
            createdAt: "2015-01-01T00:00:00Z",
            followers: { totalCount: 7 },
            repositories: { totalCount: 1, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ stargazerCount: 4, forkCount: 0, languages: { edges: [] } }] },
            contributionsCollection: { contributionYears: [year, year - 1, year - 2] },
          },
        },
      })
    }
    return json({
      data: { viewer: { contributionsCollection: {
        totalPullRequestContributions: 1, totalPullRequestReviewContributions: 0, totalIssueContributions: 0, restrictedContributionsCount: 0,
        contributionCalendar: { weeks: [{ contributionDays: [{ date: today, contributionCount: 3 }] }] },
      } } },
    })
  })
  return { fetchImpl, calls }
}

describe.skipIf(!TEST_DB)("public lookup", () => {
  let c: Container
  afterEach(async () => {
    await c?.pool.end()
  })

  async function boot() {
    const gh = github()
    const s = await setup(gh.fetchImpl, { GITHUB_TOKEN: "ghp_shared" })
    c = s.c
    for (const f of ["profile", "cards", "leaderboard"]) await c.flags.set(f, true)
    return { ...s, ...gh }
  }

  it("stores a never-seen user on first view and serves later views from the database", async () => {
    const { app, calls, jobs } = await boot()
    const first = await app.request("/v1/users/Alice", { headers: { "x-forwarded-for": "1.1.1.1" } })
    expect(first.status).toBe(200)
    const body = (await first.json()) as { profile: { login: string; stars: number; followers: number } }
    expect(body.profile).toMatchObject({ login: "alice", stars: 4, followers: 7 })
    expect(calls.auth.every((a) => a.includes("ghp_shared"))).toBe(true)

    const [u] = await c.db.select().from(users).where(eq(users.login, "alice"))
    expect(u.claimed).toBe(false)
    // Their whole history inline: the profile and every contribution year.
    expect(calls.graphql).toBe(4)
    const [snap] = await c.db.select().from(profileSnapshots).where(eq(profileSnapshots.userId, u.id))
    expect(Object.keys(snap.stats.yearTotals ?? {}).sort()).toEqual([String(year - 2), String(year - 1), String(year)])
    // Scored inline, so the first view's power level is the full one.
    expect((body as unknown as { power: { points: number } }).power.points).toBeGreaterThan(0)

    const before = { ...calls }
    const again = await app.request("/v1/users/alice", { headers: { "x-forwarded-for": "1.1.1.1" } })
    expect(again.status).toBe(200)
    const days = await app.request(`/v1/users/alice/contributions?from=${year}-01-01&to=${today}`)
    expect(days.status).toBe(200)
    expect(calls.rest).toBe(before.rest)
    expect(calls.graphql).toBe(before.graphql)

    // Nothing is left for a background job to fill in.
    await jobs.drain()
    expect(calls.graphql).toBe(before.graphql)
    expect((await c.db.select().from(contributionDays).where(eq(contributionDays.userId, u.id))).length).toBe(1)
  })

  it("compares two users nobody has signed in as", async () => {
    const { app } = await boot()
    const res = await app.request("/v1/compare?a=alice&b=bob")
    expect(res.status).toBe(200)
    const body = (await res.json()) as { a: { login: string }; b: { login: string } }
    expect([body.a.login, body.b.login]).toEqual(["alice", "bob"])
  })

  it("rejects organizations and unknown logins, and remembers the miss", async () => {
    const { app, calls } = await boot()
    expect((await app.request("/v1/users/acme")).status).toBe(404)
    expect((await app.request("/v1/users/nobody-here")).status).toBe(404)
    const rest = calls.rest
    expect((await app.request("/v1/users/nobody-here")).status).toBe(404)
    expect(calls.rest).toBe(rest)
    expect((await app.request("/v1/users/bad..login")).status).toBe(404)
  })

  it("rate limits signed-out lookups per IP, but not database reads", async () => {
    const { app } = await boot()
    expect((await app.request("/v1/users/alice", { headers: { "x-forwarded-for": "9.9.9.9" } })).status).toBe(200)
    for (let i = 0; i < 9; i++) await app.request(`/v1/users/ghost${i}`, { headers: { "x-forwarded-for": "9.9.9.9" } })
    const limited = await app.request("/v1/users/bob", { headers: { "x-forwarded-for": "9.9.9.9" } })
    expect(limited.status).toBe(429)
    expect(((await limited.json()) as { error: { message: string } }).error.message).toContain("Sign in")
    // Already stored: still free.
    expect((await app.request("/v1/users/alice", { headers: { "x-forwarded-for": "9.9.9.9" } })).status).toBe(200)
    // Another IP has its own budget.
    expect((await app.request("/v1/users/bob", { headers: { "x-forwarded-for": "8.8.8.8" } })).status).toBe(200)
  })

  it("claims the looked-up row when that person signs in", async () => {
    const { app } = await boot()
    await app.request("/v1/users/alice")
    const [before] = await c.db.select().from(users).where(eq(users.login, "alice"))
    await c.db.insert(users).values({ githubId: 101, login: "alice" }).onConflictDoUpdate({ target: users.githubId, set: { claimed: true } })
    const [after] = await c.db.select().from(users).where(eq(users.githubId, 101))
    expect(after.id).toBe(before.id)
    expect(after.claimed).toBe(true)
  })
})
