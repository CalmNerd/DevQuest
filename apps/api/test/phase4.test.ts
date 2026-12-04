import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { and, eq, sql } from "drizzle-orm"
import { duelMatches, gameSessions, gsocOrgs, pointsLedger, ratings, userAchievements, users } from "@devquest/db"
import { check, getGame, roundSeed } from "@devquest/games"
import { fakeFetch, json, setup, TEST_DB } from "./helpers"
import type { Container } from "../src/composition-root"
import { createSession } from "../src/http/session"
import { DUEL_TIMING } from "../src/features/games/duels"

type App = Awaited<ReturnType<typeof setup>>["app"]

describe.skipIf(!TEST_DB)("phase 4: games, duels, GSoC prep", () => {
  let c: Container
  const saved = { ...DUEL_TIMING }
  beforeAll(() => {
    // No countdowns in tests; think time is simulated by moving round_starts_at back.
    DUEL_TIMING.countdownMs = 0
    DUEL_TIMING.revealMs = 0
  })
  afterAll(() => Object.assign(DUEL_TIMING, saved))
  afterEach(async () => {
    await c?.pool.end()
  })

  async function boot(fetchImpl = fakeFetch()) {
    const s = await setup(fetchImpl)
    c = s.c
    for (const f of ["games", "gsoc", "leaderboard", "cards", "profile"]) await c.flags.set(f, true)
    return s
  }

  async function signIn(app: App, githubId: number, login: string) {
    const [u] = await c.db.insert(users).values({ githubId, login }).returning()
    const sid = await createSession(c, u.id, {})
    const headers = { authorization: `Session ${sid}`, "content-type": "application/json", origin: "http://localhost:3000" }
    const call = async (path: string, init: { method?: string; body?: unknown } = {}) => {
      const res = await app.request(path, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) })
      return { status: res.status, body: (await res.json()) as any }
    }
    return { user: u, call }
  }

  /** The server's answer for a round, worked out here from the stored seed (tests only). */
  const answerFor = (game: string, seed: string, round: number, difficulty: number) => check(getGame(game)!, roundSeed(seed, round), difficulty, -1).correctIndex

  it("solo runs check answers on the server and never send them", async () => {
    const { app } = await boot()
    const me = await signIn(app, 10, "solo")
    const start = await me.call("/v1/games/sessions", { method: "POST", body: { mode: "solo", game: "http-status", difficulty: 1 } })
    expect(start.status).toBe(200)
    const s = start.body.session
    expect(s.question.choices.length).toBeGreaterThan(1)
    expect(JSON.stringify(start.body)).not.toMatch(/"answer"|"explanation"/)
    const [row] = await c.db.select().from(gameSessions).where(eq(gameSessions.id, s.id))

    expect((await me.call(`/v1/games/sessions/${s.id}/answer`, { method: "POST", body: { round: 2, answer: 0 } })).status).toBe(409)

    for (let round = 1; round <= row.rounds; round++) {
      // Spread the think time so the run looks human.
      await c.db.update(gameSessions).set({ roundIssuedAt: sql`now() - ${`${1200 + round * 173} milliseconds`}::interval` }).where(eq(gameSessions.id, s.id))
      const right = answerFor(row.game, row.seed, round, row.difficulty)
      const answer = round === 3 ? (right + 1) % 4 : right
      const res = await me.call(`/v1/games/sessions/${s.id}/answer`, { method: "POST", body: { round, answer } })
      expect(res.status).toBe(200)
      expect(res.body.correct).toBe(round !== 3)
      expect(res.body.correctIndex).toBe(right)
    }
    const done = (await me.call(`/v1/games/sessions/${s.id}`)).body.session
    expect(done).toMatchObject({ finished: true, correct: 9, question: null, flags: [] })
    expect(done.pointsAwarded).toBe(Math.floor(done.score / 10))
    const [ledger] = await c.db.select().from(pointsLedger).where(and(eq(pointsLedger.userId, me.user.id), eq(pointsLedger.ref, `game:${s.id}`)))
    expect(ledger).toMatchObject({ source: "game", amount: done.pointsAwarded })

    // The run is in the player's history.
    const history = (await me.call("/v1/users/solo/games")).body
    expect(history.stats).toMatchObject({ runs: 1, bestScore: done.score, correctPercent: 90, pointsEarned: done.pointsAwarded })
    expect(history.recent[0]).toMatchObject({ id: s.id, mode: "solo", correct: 9, pointsAwarded: done.pointsAwarded, flagged: false })
  })

  it("counts a round past its deadline as missed and flags bot-like timing", async () => {
    const { app } = await boot()
    const me = await signIn(app, 11, "bot")
    const s = (await me.call("/v1/games/sessions", { method: "POST", body: { mode: "solo", game: "big-o" } })).body.session
    const [row] = await c.db.select().from(gameSessions).where(eq(gameSessions.id, s.id))

    await c.db.update(gameSessions).set({ roundIssuedAt: sql`now() - interval '30 seconds'` }).where(eq(gameSessions.id, s.id))
    const late = await me.call(`/v1/games/sessions/${s.id}/answer`, { method: "POST", body: { round: 1, answer: answerFor(row.game, row.seed, 1, row.difficulty) } })
    expect(late.body).toMatchObject({ late: true, correct: false, points: 0 })

    // Instant correct answers for the rest: flagged, no points.
    for (let round = 2; round <= row.rounds; round++) {
      await me.call(`/v1/games/sessions/${s.id}/answer`, { method: "POST", body: { round, answer: answerFor(row.game, row.seed, round, row.difficulty) } })
    }
    const done = (await me.call(`/v1/games/sessions/${s.id}`)).body.session
    expect(done.flags).toContain("too_fast")
    expect(done.pointsAwarded).toBe(0)
  })

  it("allows one daily run per day and ranks it", async () => {
    const { app, jobs } = await boot()
    await jobs.enqueue("games.daily-seed", {})
    await jobs.drain()
    const me = await signIn(app, 12, "daily")
    const s = (await me.call("/v1/games/sessions", { method: "POST", body: { mode: "daily" } })).body.session
    expect(s.mode).toBe("daily")
    const [row] = await c.db.select().from(gameSessions).where(eq(gameSessions.id, s.id))
    for (let round = 1; round <= row.rounds; round++) {
      await c.db.update(gameSessions).set({ roundIssuedAt: sql`now() - ${`${900 + round * 211} milliseconds`}::interval` }).where(eq(gameSessions.id, s.id))
      await me.call(`/v1/games/sessions/${s.id}/answer`, { method: "POST", body: { round, answer: answerFor(row.game, row.seed, round, row.difficulty) } })
    }
    expect((await me.call("/v1/games/sessions", { method: "POST", body: { mode: "daily" } })).status).toBe(409)
    const board = (await me.call("/v1/games/daily")).body
    expect(board.players).toBe(1)
    expect(board.board[0]).toMatchObject({ rank: 1, correct: 10, user: { login: "daily" } })
  })

  it("exit check: a full ranked duel with server-checked answers updates ratings on the leaderboard", async () => {
    const { app, jobs } = await boot()
    const ana = await signIn(app, 20, "ana")
    const bo = await signIn(app, 21, "bo")

    expect((await ana.call("/v1/duels/queue", { method: "POST" })).body.status).toBe("queued")
    const matched = (await bo.call("/v1/duels/queue", { method: "POST" })).body
    expect(matched.status).toBe("matched")
    expect((await ana.call("/v1/duels/queue")).body).toMatchObject({ status: "matched", matchId: matched.matchId })
    const id = matched.matchId as string
    const [m] = await c.db.select().from(duelMatches).where(eq(duelMatches.id, id))

    for (let round = 1; round <= m.rounds; round++) {
      await c.db.update(duelMatches).set({ roundStartsAt: sql`now() - ${`${1500 + round * 137} milliseconds`}::interval`, roundDeadline: sql`now() + interval '15 seconds'` }).where(eq(duelMatches.id, id))
      const viewA = (await ana.call(`/v1/duels/${id}`)).body.duel
      const viewB = (await bo.call(`/v1/duels/${id}`)).body.duel
      // Same seed, same question for both; no answer in the payload.
      expect(viewA.round).toBe(round)
      expect(viewA.question).toEqual(viewB.question)
      expect(JSON.stringify(viewA)).not.toMatch(/"answer"/)

      const right = answerFor(m.game, m.seed, round, m.difficulty)
      const a = await ana.call(`/v1/duels/${id}/answer`, { method: "POST", body: { round, answer: right } })
      expect(a.body.correct).toBe(true)
      expect(a.body.duel.round).toBe(round) // waits for the opponent
      expect((await ana.call(`/v1/duels/${id}/answer`, { method: "POST", body: { round, answer: right } })).status).toBe(409)
      await c.db.update(duelMatches).set({ roundStartsAt: sql`now() - ${`${2600 + round * 91} milliseconds`}::interval` }).where(eq(duelMatches.id, id))
      const b = await bo.call(`/v1/duels/${id}/answer`, { method: "POST", body: { round, answer: round % 2 ? (right + 1) % 4 : right } })
      expect(b.body.correct).toBe(round % 2 === 0)
    }

    const final = (await ana.call(`/v1/duels/${id}`)).body.duel
    expect(final).toMatchObject({ status: "finished", result: "win" })
    expect(final.history).toHaveLength(m.rounds)
    expect(final.ratingDelta).toBeGreaterThan(0)
    expect((await bo.call(`/v1/duels/${id}`)).body.duel.result).toBe("loss")

    const [ra] = await c.db.select().from(ratings).where(eq(ratings.userId, ana.user.id))
    const [rb] = await c.db.select().from(ratings).where(eq(ratings.userId, bo.user.id))
    expect(ra).toMatchObject({ games: 1, wins: 1 })
    expect(ra.rating).toBeGreaterThan(1500)
    expect(rb.rating).toBeLessThan(1500)
    expect(await c.db.select().from(userAchievements).where(and(eq(userAchievements.userId, ana.user.id), eq(userAchievements.code, "duel_first_win")))).toHaveLength(1)
    expect(await c.db.select().from(pointsLedger).where(eq(pointsLedger.ref, `duel:${id}`))).toHaveLength(2)

    await jobs.enqueue("leaderboard.refresh", {})
    await jobs.drain()
    const board = (await ana.call("/v1/leaderboards/game_rating?period=all")).body
    expect(board.items.map((e: any) => [e.user.login, e.value])).toEqual([
      ["ana", Math.round(ra.rating)],
      ["bo", Math.round(rb.rating)],
    ])
    const card = (await ana.call("/v1/cards/ana")).body.card
    expect(card.game).toMatchObject({ rating: Math.round(ra.rating), games: 1, wins: 1, rank: 1 })
  })

  it("closes a round at its deadline when a player goes quiet, and a bot forfeits", async () => {
    const { app } = await boot()
    const ana = await signIn(app, 30, "ana")
    const bot = await signIn(app, 31, "bot")
    await ana.call("/v1/duels/queue", { method: "POST" })
    const id = (await bot.call("/v1/duels/queue", { method: "POST" })).body.matchId
    const [m] = await c.db.select().from(duelMatches).where(eq(duelMatches.id, id))

    for (let round = 1; round <= m.rounds; round++) {
      const right = answerFor(m.game, m.seed, round, m.difficulty)
      // The bot answers the instant the round opens.
      await c.db.update(duelMatches).set({ roundStartsAt: sql`now() - interval '5 milliseconds'`, roundDeadline: sql`now() + interval '15 seconds'` }).where(eq(duelMatches.id, id))
      await bot.call(`/v1/duels/${id}/answer`, { method: "POST", body: { round, answer: right } })
      if (round === 2) {
        // Ana stays quiet: once the deadline passes the round closes without her.
        await c.db.update(duelMatches).set({ roundDeadline: sql`now() - interval '5 seconds'` }).where(eq(duelMatches.id, id))
        expect((await ana.call(`/v1/duels/${id}`)).body.duel.round).toBe(3)
        continue
      }
      await c.db.update(duelMatches).set({ roundStartsAt: sql`now() - ${`${3000 + round * 250} milliseconds`}::interval` }).where(eq(duelMatches.id, id))
      await ana.call(`/v1/duels/${id}/answer`, { method: "POST", body: { round, answer: (right + 1) % 4 } })
    }
    const [done] = await c.db.select().from(duelMatches).where(eq(duelMatches.id, id))
    expect(done.status).toBe("finished")
    expect(done.flagsB.length ? done.flagsB : done.flagsA).toContain("too_fast")
    // Ana scored nothing but wins on forfeit.
    expect((await ana.call(`/v1/duels/${id}`)).body.duel.result).toBe("win")
    expect(await c.db.select().from(pointsLedger).where(and(eq(pointsLedger.userId, bot.user.id), eq(pointsLedger.ref, `duel:${id}`)))).toHaveLength(0)
  })

  it("tracks GSoC targets with the user's token and builds the aspirants board", async () => {
    const searches: string[] = []
    const fetchImpl = fakeFetch((url) => {
      if (url.hostname !== "api.github.com" || url.pathname !== "/search/issues") return undefined
      const q = url.searchParams.get("q")!
      searches.push(q)
      const total = q.includes("is:merged") ? 2 : q.includes("type:pr author:") ? 3 : q.includes("type:issue") ? 1 : 4
      return json({ total_count: total, incomplete_results: false, items: total ? [{ created_at: "2026-03-01T00:00:00Z" }] : [] })
    })
    const { app, jobs } = await boot(fetchImpl)
    const me = await signIn(app, 40, "aspirant")
    await c.broker.storeTokens(me.user.id, { accessToken: "ghu_x", refreshToken: null, expiresAt: null, refreshExpiresAt: null })
    await signIn(app, 41, "bystander")
    await c.db.insert(gsocOrgs).values([
      { slug: "acme", name: "Acme Foundation", githubOrg: "acme", githubOrgSource: "auto" },
      { slug: "nomap", name: "No Map Org" },
    ])

    expect((await me.call("/v1/me/gsoc/targets", { method: "PUT", body: { orgs: ["missing"] } })).status).toBe(400)
    const put = await me.call("/v1/me/gsoc/targets", { method: "PUT", body: { orgs: ["acme", "No Map Org"] } })
    expect(put.body.targets).toHaveLength(2)
    await jobs.drain()

    const targets = (await me.call("/v1/me/gsoc/targets")).body.targets
    expect(targets.find((t: any) => t.org.slug === "acme")).toMatchObject({ prs: 3, mergedPrs: 2, issues: 1, reviews: 4, firstPrAt: "2026-03-01T00:00:00.000Z" })
    expect(targets.find((t: any) => t.org.slug === "nomap").trackedAt).not.toBeNull()
    expect(searches.every((q) => q.includes("org:acme") && q.includes("aspirant"))).toBe(true)

    const profile = (await me.call("/v1/users/aspirant")).body
    expect(profile.achievements.map((a: any) => a.code)).toContain("gsoc_first_pr")
    const gsocPoints = await c.db.select().from(pointsLedger).where(and(eq(pointsLedger.userId, me.user.id), eq(pointsLedger.source, "gsoc")))
    expect(gsocPoints.reduce((n, r) => n + r.amount, 0)).toBe(20)

    // Running again pays nothing twice.
    await jobs.enqueue("gsoc.track-all", {})
    await jobs.drain()
    expect(await c.db.select().from(pointsLedger).where(eq(pointsLedger.userId, me.user.id))).toHaveLength(gsocPoints.length + 1)

    await jobs.enqueue("leaderboard.refresh", {})
    await jobs.drain()
    const board = (await me.call("/v1/leaderboards/points?period=all&scope=gsoc")).body
    expect(board.scope).toBe("gsoc")
    expect(board.items.map((e: any) => e.user.login)).toEqual(["aspirant"])
    expect((await me.call("/v1/cards/aspirant")).body.card.gsoc).toMatchObject({ orgs: ["Acme Foundation", "No Map Org"], prs: 3, mergedPrs: 2 })
  })
})
