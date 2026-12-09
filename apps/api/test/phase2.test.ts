import { afterEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { periodKey } from "@devquest/core"
import { contributionDays, pointsLedger, profileSnapshots, profileStatHistory, userAchievements, users, type ProfileStats } from "@devquest/db"
import { setup, TEST_DB } from "./helpers"
import type { Container } from "../src/composition-root"

const today = new Date().toISOString().slice(0, 10)
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

function stats(over: Partial<ProfileStats>): ProfileStats {
  return {
    publicRepos: 3, totalStars: 0, totalForks: 0, totalContributions: 0, pullRequests: 0, reviews: 0, issues: 0,
    currentStreak: 0, longestStreak: 0, createdAt: "2018-01-01T00:00:00Z", bio: null, location: null, company: null, blog: null, twitter: null, yearTotals: {},
    ...over,
  }
}

describe.skipIf(!TEST_DB)("phase 2: points, leaderboards, compare, cards", () => {
  let c: Container
  afterEach(async () => {
    await c?.pool.end()
  })

  async function seed() {
    const s = await setup()
    c = s.c
    for (const f of ["profile", "leaderboard", "cards"]) await c.flags.set(f, true)
    const mk = async (githubId: number, login: string, stars: number, lang: string, days: [string, number][]) => {
      const [u] = await c.db.insert(users).values({ githubId, login, name: login.toUpperCase() }).returning()
      const total = days.reduce((n, [, k]) => n + k, 0)
      await c.db.insert(profileSnapshots).values({
        userId: u.id, syncedAt: new Date(), followers: 10, stars, repos: 3,
        topLanguages: [{ name: lang, bytes: 100 }],
        stats: stats({ totalStars: stars, totalContributions: total, currentStreak: days.length, longestStreak: days.length, pullRequests: 7 }),
      })
      await c.db.insert(contributionDays).values(days.map(([date, count]) => ({ userId: u.id, date, count })))
      return u
    }
    const alice = await mk(10, "alice", 900, "TypeScript", [[today, 5], [daysAgo(1), 4]])
    const bob = await mk(11, "bob", 20, "Go", [[today, 50]])
    for (const u of [alice, bob]) await s.jobs.enqueue("points.apply", { userId: u.id })
    await s.jobs.drain()
    await s.jobs.enqueue("leaderboard.refresh", {})
    await s.jobs.drain()
    return { ...s, alice, bob }
  }

  it("writes idempotent ledger rows and achievement unlocks", async () => {
    const { jobs, alice } = await seed()
    const before = await c.db.select().from(pointsLedger).where(eq(pointsLedger.userId, alice.id))
    await jobs.enqueue("points.apply", { userId: alice.id })
    await jobs.drain()
    const after = await c.db.select().from(pointsLedger).where(eq(pointsLedger.userId, alice.id))
    expect(after.length).toBe(before.length)
    expect(after.some((r) => r.ref === `contrib:${today}`)).toBe(true)
    const ach = await c.db.select().from(userAchievements).where(eq(userAchievements.userId, alice.id))
    expect(ach.map((a) => a.code)).toContain("stars")
  })

  it("serves period boards with a daily contribution cap and scopes", async () => {
    const { app } = await seed()
    const res = await app.request("/v1/leaderboards/contributions?period=day")
    expect(res.status).toBe(200)
    const body = (await res.json()) as { items: { user: { login: string }; value: number; rank: number }[]; periodKey: string }
    expect(body.periodKey).toBe(periodKey("day", new Date()))
    expect(body.items.map((i) => [i.user.login, i.value])).toEqual([["bob", 50], ["alice", 5]])

    // Points cap contributions at 20 a day, so alice's stars put her on top.
    const points = (await (await app.request("/v1/leaderboards/points?period=all")).json()) as { items: { user: { login: string } }[] }
    expect(points.items[0].user.login).toBe("alice")

    const go = (await (await app.request("/v1/leaderboards/contributions?period=week&scope=language:go")).json()) as { items: { user: { login: string } }[] }
    expect(go.items.map((i) => i.user.login)).toEqual(["bob"])

    expect((await app.request("/v1/leaderboards/pull_requests?period=week")).status).toBe(400)
    expect((await app.request("/v1/leaderboards/stars?period=all")).status).toBe(200)
  })

  it("shows the same power level on the profile and on every leaderboard, even before a rebuild", async () => {
    const { app, alice } = await seed()
    type Power = { points: number; level: number }
    const profile = async () => ((await (await app.request("/v1/users/alice")).json()) as { power: Power }).power
    const board = async (q: string) =>
      ((await (await app.request(`/v1/leaderboards/${q}`)).json()) as { items: { user: { login: string }; power: Power }[] }).items.find((i) => i.user.login === "alice")!.power
    const p = await profile()
    expect(p.points).toBeGreaterThan(0)
    for (const q of ["points?period=all", "points?period=week", "contributions?period=day", "stars?period=all"]) {
      expect(await board(q)).toEqual({ points: p.points, level: p.level })
    }
    // New points land before the next leaderboard rebuild: rows still match the profile.
    await c.db.insert(pointsLedger).values({ userId: alice.id, source: "achievement", ref: "test:bonus", amount: 5000, occurredAt: new Date() })
    const after = await profile()
    expect(after.points).toBe(p.points + 5000)
    expect(await board("points?period=all")).toEqual({ points: after.points, level: after.level })
  })

  it("serves every period for points, commits, streak, stars, repos and followers", async () => {
    const { app, jobs, alice, bob } = await seed()
    // Alice had 800 stars and 8 followers ten days ago; bob has no history before today.
    await c.db.insert(profileStatHistory).values([
      { userId: alice.id, date: daysAgo(10), stars: 800, followers: 8, repos: 3 },
      { userId: alice.id, date: today, stars: 900, followers: 10, repos: 3 },
      { userId: bob.id, date: today, stars: 20, followers: 10, repos: 3 },
    ])
    await jobs.enqueue("leaderboard.refresh", {})
    await jobs.drain()

    for (const metric of ["points", "contributions", "streak", "stars", "repos", "followers"]) {
      for (const period of ["day", "week", "month", "year", "all"]) {
        const res = await app.request(`/v1/leaderboards/${metric}?period=${period}`)
        expect(res.status, `${metric} ${period}`).toBe(200)
      }
    }
    const board = async (path: string) =>
      ((await (await app.request(path)).json()) as { items: { user: { login: string }; value: number }[] }).items.map((i) => [i.user.login, i.value])

    expect(await board("/v1/leaderboards/stars?period=week")).toEqual([["alice", 100]])
    expect(await board("/v1/leaderboards/followers?period=day")).toEqual([["alice", 2]])
    expect(await board("/v1/leaderboards/repos?period=week")).toEqual([])
    expect(await board("/v1/leaderboards/streak?period=rolling30")).toEqual([["alice", 2], ["bob", 1]])
    expect(await board("/v1/leaderboards/stars?period=all")).toEqual([["alice", 900], ["bob", 20]])
  })

  it("pages with a cursor", async () => {
    const { app } = await seed()
    const first = (await (await app.request("/v1/leaderboards/contributions?period=all&limit=1")).json()) as { items: unknown[]; nextCursor: string }
    expect(first.items).toHaveLength(1)
    const second = (await (await app.request(`/v1/leaderboards/contributions?period=all&limit=1&cursor=${first.nextCursor}`)).json()) as { items: { rank: number }[]; nextCursor: string | null }
    expect(second.items[0].rank).toBe(2)
    expect(second.nextCursor).toBeNull()
  })

  it("archives ended periods and shows the previous rank", async () => {
    const { jobs, app } = await seed()
    // Freeze yesterday's day board, then check today's board reports yesterday's rank.
    await jobs.enqueue("leaderboard.close-period", { day: daysAgo(1) })
    await jobs.drain()
    const archived = (await (await app.request(`/v1/leaderboards/contributions/archive?periodKey=day:${daysAgo(1)}`)).json()) as { items: { user: { login: string }; rank: number }[] }
    expect(archived.items.map((i) => i.user.login)).toEqual(["alice"])
    const todayBoard = (await (await app.request("/v1/leaderboards/contributions?period=day")).json()) as { items: { user: { login: string }; previousRank: number | null }[] }
    expect(todayBoard.items.find((i) => i.user.login === "alice")!.previousRank).toBe(1)
  })

  it("compares two snapshots without calling GitHub", async () => {
    const { app } = await seed()
    const res = await app.request("/v1/compare?a=alice&b=bob")
    expect(res.status).toBe(200)
    const body = (await res.json()) as { a: { login: string }; metrics: { category: string; winner: string }[]; winner: string }
    expect(body.a.login).toBe("alice")
    expect(body.metrics.find((m) => m.category === "stars")!.winner).toBe("a")
    expect((await app.request("/v1/compare?a=alice&b=nobody")).status).toBe(404)
  })

  it("serves card data and the profile with achievements and power", async () => {
    const { app } = await seed()
    const card = (await (await app.request("/v1/cards/ALICE")).json()) as { card: { stats: { stars: number }; rank: { points: number }; power: { points: number } } }
    expect(card.card.stats.stars).toBe(900)
    expect(card.card.rank.points).toBe(1)
    const profile = (await (await app.request("/v1/users/alice")).json()) as { power: { points: number }; achievements: { code: string }[] }
    expect(profile.power.points).toBeGreaterThan(0)
    expect(profile.achievements.length).toBeGreaterThan(0)
  })

  it("hides a feature when its flag is off", async () => {
    const { app } = await seed()
    await c.flags.set("leaderboard", false)
    const res = await app.request("/v1/leaderboards/points")
    expect(res.status).toBe(404)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("feature_disabled")
  })
})
