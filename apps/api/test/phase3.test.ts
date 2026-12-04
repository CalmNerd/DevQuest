import { afterEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { issues, repoStarHistory, repos, sourceHealth, users } from "@devquest/db"
import type { IssueSource, IssueStateReader, RepoSource, RepoStatsReader, SourcedIssue, SourcedRepo } from "@devquest/ports"
import { setup, TEST_DB } from "./helpers"
import type { Container } from "../src/composition-root"
import { createSession } from "../src/http/session"
import { importGsocYear } from "../src/features/gsoc/import"

const issue = (over: Partial<SourcedIssue>): SourcedIssue => ({
  githubId: 1,
  repoFullName: "acme/app",
  number: 1,
  title: "Fix it",
  url: "https://github.com/acme/app/issues/1",
  state: "open",
  labels: [],
  author: "x",
  assignees: 0,
  comments: 0,
  linkedPr: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...over,
})

const repo = (id: number, fullName: string, stars: number, over: Partial<SourcedRepo> = {}): SourcedRepo => ({
  githubId: id,
  fullName,
  description: `${fullName} repo`,
  language: "TypeScript",
  topics: ["web"],
  license: "MIT",
  stars,
  forks: 1,
  openIssues: 2,
  archived: false,
  createdAt: "2020-01-01T00:00:00Z",
  pushedAt: new Date().toISOString(),
  homepage: null,
  ownerAvatarUrl: null,
  ...over,
})

describe.skipIf(!TEST_DB)("phase 3: discovery", () => {
  let c: Container
  afterEach(async () => {
    await c?.pool.end()
  })

  const labelSource: IssueSource = {
    name: "issues:test-labels",
    fetch: async () => [
      issue({ number: 1, title: "Add dark mode [$50 bounty]", labels: ["💎 Bounty"] }),
      issue({ number: 2, title: "Typo in docs", labels: ["good first issue"] }),
      issue({ number: 3, title: "Taken already", labels: ["good first issue"], assignees: 1, repoFullName: "other/lib", url: "https://github.com/other/lib/issues/3" }),
    ],
  }
  const algora: IssueSource = {
    name: "issues:test-algora",
    fetch: async () => [issue({ githubId: null, number: 1, title: null, labels: [], bounty: { amountCents: 25000, currency: "USD", confidence: 1 } })],
  }
  const crawl: RepoSource = {
    name: "repos:test",
    fetch: async (w, page) => {
      // The widest window "has" 1,500 results so the crawler must split it.
      const wide = w.createdFrom === "2008-01-01" && w.createdTo === new Date().toISOString().slice(0, 10)
      if (wide) return { repos: [], total: 1500 }
      if (page > 1 || w.minStars !== 50000) return { repos: [], total: 0 }
      return { repos: [repo(100, "acme/app", 60000), repo(101, "other/lib", 55000, { language: "Go", topics: ["cli"] })], total: 2 }
    },
  }
  const state: IssueStateReader = {
    read: async (items) =>
      new Map(
        items.map((i) => [
          `${i.repoFullName.toLowerCase()}#${i.number}`,
          i.number === 2 ? { githubId: 2, title: "Typo in docs", state: "closed" as const, assignees: 0, comments: 0, linkedPr: false, labels: ["good first issue"], updatedAt: null } : { githubId: 9, title: `Real title ${i.number}`, state: "open" as const, assignees: 0, comments: 4, linkedPr: i.number === 1, labels: i.number === 1 ? ["💎 Bounty", "$250"] : ["good first issue"], updatedAt: new Date().toISOString() },
        ]),
      ),
  }
  const stats: RepoStatsReader = { read: async (names) => new Map(names.map((n) => [n.toLowerCase(), { stars: n === "acme/app" ? 60500 : 55010, forks: 2, archived: false, pushedAt: null }])) }

  async function seed() {
    const s = await setup(undefined, {}, { issueSources: [labelSource, algora], repoSource: crawl, issueState: state, repoStats: stats })
    c = s.c
    for (const f of ["issues", "repos", "gsoc"]) await c.flags.set(f, true)
    return s
  }

  const get = async (app: { request: (p: string, init?: RequestInit) => Response | Promise<Response> }, path: string, init?: RequestInit) => {
    const res = await app.request(path, init)
    return { status: res.status, body: (await res.json()) as any }
  }

  it("merges sources, parses bounties and lets the platform figure win", async () => {
    const { app, jobs } = await seed()
    await jobs.enqueue("issues.ingest", {})
    await jobs.drain()
    const rows = await c.db.select().from(issues).orderBy(issues.key)
    expect(rows.map((r) => r.key)).toEqual(["acme/app#1", "acme/app#2", "other/lib#3"])
    const bounty = rows[0]
    expect(bounty.sources.sort()).toEqual(["issues:test-algora", "issues:test-labels"])
    expect(bounty.title).toBe("Add dark mode [$50 bounty]") // the placeholder never replaced it
    expect(bounty.bountyAmountCents).toBe(25000)
    expect(bounty.bountyConfidence).toBe(1)
    expect(rows[1]).toMatchObject({ difficulty: "beginner", isBounty: false })
    const health = await c.db.select().from(sourceHealth)
    expect(health.map((h) => h.source).sort()).toEqual(["issues:test-algora", "issues:test-labels"])

    const all = await get(app, "/v1/issues")
    expect(all.body.total).toBe(3)
    const bounties = await get(app, "/v1/issues?bounty=true&minAmount=100&sort=amount")
    expect(bounties.body.items.map((i: any) => i.key)).toEqual(["acme/app#1"])
    expect(bounties.body.items[0].bounty).toEqual({ amountCents: 25000, currency: "USD", confidence: 1 })
    const beginner = await get(app, "/v1/issues?difficulty=beginner&unassigned=true")
    expect(beginner.body.items.map((i: any) => i.key)).toEqual(["acme/app#2"])
    const paged = await get(app, "/v1/issues?limit=2")
    expect(paged.body.items).toHaveLength(2)
    const next = await get(app, `/v1/issues?limit=2&cursor=${paged.body.nextCursor}`)
    expect(next.body.items).toHaveLength(1)
    expect(next.body.nextCursor).toBeNull()
  })

  it("refresh-state drops closed issues and records linked PRs", async () => {
    const { app, jobs } = await seed()
    await jobs.enqueue("issues.ingest", {})
    await jobs.drain()
    await jobs.enqueue("issues.refresh-state", {})
    await jobs.drain()
    const open = await get(app, "/v1/issues")
    expect(open.body.items.map((i: any) => i.key).sort()).toEqual(["acme/app#1", "other/lib#3"])
    const one = open.body.items.find((i: any) => i.key === "acme/app#1")
    expect(one.linkedPr).toBe(true)
    expect((await get(app, "/v1/issues?noLinkedPr=true")).body.items.map((i: any) => i.key)).toEqual(["other/lib#3"])
  })

  it("crawls repos past the search cap, links issues, and computes trending from star history", async () => {
    const { app, jobs } = await seed()
    await jobs.enqueue("issues.ingest", {})
    await jobs.drain()
    await jobs.enqueue("repos.crawl", { band: 0 })
    await jobs.drain()
    const stored = await c.db.select().from(repos).orderBy(repos.id)
    expect(stored.map((r) => r.fullName)).toEqual(["acme/app", "other/lib"])
    const [linked] = await c.db.select().from(issues).where(eq(issues.key, "acme/app#2"))
    expect(linked.repoId).toBe(100)
    expect(stored[0].goodFirstIssues).toBe(1)

    // Yesterday's history, then today's refresh: acme/app +500, other/lib +10.
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    await c.db.insert(repoStarHistory).values([
      { repoId: 100, date: yesterday, stars: 60000 },
      { repoId: 101, date: yesterday, stars: 55000 },
    ])
    await jobs.enqueue("repos.star-history", {})
    await jobs.drain()
    const trending = await get(app, "/v1/repos/trending?window=1")
    expect(trending.body.items.map((r: any) => [r.fullName, r.starsGained])).toEqual([
      ["acme/app", 500],
      ["other/lib", 10],
    ])
    expect((await get(app, "/v1/repos/trending?window=1&language=go")).body.items).toHaveLength(1)

    expect((await get(app, "/v1/repos?language=Go")).body.items.map((r: any) => r.fullName)).toEqual(["other/lib"])
    expect((await get(app, "/v1/repos?hasGoodFirstIssues=true")).body.items.map((r: any) => r.fullName)).toEqual(["acme/app"])
    expect((await get(app, "/v1/issues?minRepoStars=60000")).body.items.map((i: any) => i.key).sort()).toEqual(["acme/app#1", "acme/app#2"])
    expect((await get(app, "/v1/issues?language=go")).body.items.map((i: any) => i.key)).toEqual(["other/lib#3"])
  })

  it("imports GSoC years, maps orgs to GitHub, and filters issues and repos by GSoC org", async () => {
    const { app, jobs } = await seed()
    await jobs.enqueue("repos.crawl", { band: 0 })
    await jobs.enqueue("issues.ingest", {})
    await jobs.drain()
    const org = (year: number) => ({
      name: "Acme Foundation",
      description: `Acme in ${year}`,
      url: "https://github.com/acme",
      image_url: "https://img",
      image_background_color: "#fff",
      category: "Web",
      projects_url: `https://gsoc/${year}`,
      topics: [`t${year}`],
      technologies: ["typescript"],
      num_projects: 1,
      projects: [{ title: `Project ${year}`, short_description: "s", description: "d", student_name: "Sam", code_url: null, proposal_id: `p${year}`, project_url: "https://p" }],
    })
    await importGsocYear(c, { year: 2024, organizations: [org(2024), { ...org(2024), name: "No GitHub", url: "https://nogh.org" }] })
    await importGsocYear(c, { year: 2025, organizations: [org(2025)] })
    await importGsocYear(c, { year: 2025, organizations: [org(2025)] }) // idempotent

    const list = await get(app, "/v1/gsoc/orgs?minYears=2")
    expect(list.body.organizations).toHaveLength(1)
    expect(list.body.organizations[0]).toMatchObject({ slug: "acme-foundation", years: [2025, 2024], num_projects: 2, github_org: "acme", description: "Acme in 2025" })
    expect(list.body.organizations[0].topics.sort()).toEqual(["t2024", "t2025"])
    expect(list.body.years).toEqual([2025, 2024])

    const detail = await get(app, "/v1/gsoc/orgs/acme-foundation")
    expect(Object.keys(detail.body.organization.projectsByYear).sort()).toEqual(["2024", "2025"])
    expect(detail.body.topRepos.map((r: any) => r.fullName)).toEqual(["acme/app"])
    expect(detail.body.beginnerIssues.map((i: any) => i.key)).toEqual(["acme/app#2"])
    expect((await get(app, "/v1/gsoc/orgs/Acme%20Foundation")).status).toBe(200)

    const overview = await get(app, "/v1/gsoc/overview")
    expect(overview.body.chartData).toEqual([
      { year: 2024, projects: 2, organizations: 2 },
      { year: 2025, projects: 1, organizations: 1 },
    ])

    expect((await get(app, "/v1/issues?gsoc=any")).body.items.every((i: any) => i.repoFullName === "acme/app")).toBe(true)
    expect((await get(app, "/v1/repos?gsoc=acme-foundation")).body.items.map((r: any) => r.fullName)).toEqual(["acme/app"])

    // An admin remaps; the next import keeps the admin's choice.
    const [admin] = await c.db.insert(users).values({ githubId: 1, login: "root", role: "admin" }).returning()
    const sid = await createSession(c, admin.id, {})
    const patch = await get(app, "/v1/admin/gsoc/orgs/acme-foundation", {
      method: "PATCH",
      headers: { authorization: `Session ${sid}`, "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ githubOrg: "other" }),
    })
    expect(patch.status).toBe(200)
    expect((await get(app, "/v1/repos?gsoc=acme-foundation")).body.items.map((r: any) => r.fullName)).toEqual(["other/lib"])
    await importGsocYear(c, { year: 2025, organizations: [org(2025)] })
    expect((await get(app, "/v1/gsoc/orgs/acme-foundation")).body.organization.github_org).toBe("other")
  })

  it("saves filters per user and counts new matches for weekly alerts", async () => {
    const { app, jobs } = await seed()
    const [u] = await c.db.insert(users).values({ githubId: 5, login: "sam" }).returning()
    const sid = await createSession(c, u.id, {})
    const headers = { authorization: `Session ${sid}`, "content-type": "application/json", origin: "http://localhost:3000" }
    const created = await get(app, "/v1/me/saved-filters", { method: "POST", headers, body: JSON.stringify({ name: "Bounties", query: { bounty: true }, alert: "weekly" }) })
    expect(created.status).toBe(200)
    expect((await get(app, "/v1/me/saved-filters")).status).toBe(401)

    await jobs.enqueue("issues.ingest", {})
    await jobs.drain()
    await jobs.enqueue("issues.alerts", {})
    await jobs.drain()
    const list = await get(app, "/v1/me/saved-filters", { headers })
    expect(list.body.items[0]).toMatchObject({ name: "Bounties", newMatches: 1 })
    await get(app, `/v1/me/saved-filters/${list.body.items[0].id}/seen`, { method: "POST", headers })
    expect((await get(app, "/v1/me/saved-filters", { headers })).body.items[0].newMatches).toBe(0)
    expect((await get(app, `/v1/me/saved-filters/${list.body.items[0].id}`, { method: "DELETE", headers })).status).toBe(200)
  })
})
