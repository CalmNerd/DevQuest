import crypto from "node:crypto"
import type { Hono } from "hono"
import { streamSSE } from "hono/streaming"
import { z } from "zod"
import { and, asc, eq, ne, or, sql } from "drizzle-orm"
import { routes, type DuelView } from "@devquest/contracts"
import { duelAnswers, duelMatches, duelQueue, ratings, users, type DuelMatch } from "@devquest/db"
import { check, DEFAULT_RATING, GAME_CODES, generate, rateDuel, roundSeed, score, timingFlags, type Rating } from "@devquest/games"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { ApiError, notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { award, gameInfo, gameOr404, GRACE_MS, newSeed, ROUND_LIMIT_MS, unlockEventAchievement, type DbOrTx } from "./common"

export const DUEL_ROUNDS = 5
export const DUEL_DIFFICULTY = 2
/** Pauses before a round starts: a countdown after matching, and a reveal between rounds. Tests set these to 0. */
export const DUEL_TIMING = { countdownMs: 3_000, revealMs: 2_500 }
/** Rating window for matchmaking; it widens the longer a player waits. */
export const matchWindow = (waitSeconds: number) => Math.min(800, 150 + 25 * waitSeconds)
/** Ratings with fewer games than this are shown as provisional. */
export const PROVISIONAL_BELOW = 5

const room = (matchId: string) => `duel:${matchId}`
type Event = { event: "round" | "answered" | "finished"; data: Record<string, unknown> }

async function ratingOf(db: DbOrTx, userId: string) {
  const [r] = await db.select().from(ratings).where(eq(ratings.userId, userId))
  return r ?? { userId, ...DEFAULT_RATING, games: 0, wins: 0 }
}

const ratingView = (r: { rating: number; rd: number; games: number; wins: number }) => ({
  rating: Math.round(r.rating),
  rd: Math.round(r.rd),
  games: r.games,
  wins: r.wins,
  provisional: r.games < PROVISIONAL_BELOW,
})

const scheduleTick = (c: Container, m: Pick<DuelMatch, "id" | "currentRound" | "roundDeadline">, dedupe = true) =>
  c.jobs.enqueue(
    "games.duel-tick",
    { matchId: m.id, round: m.currentRound },
    { delayMs: Math.max(0, m.roundDeadline.getTime() + GRACE_MS - Date.now()), dedupeKey: dedupe ? `duel-tick:${m.id}:${m.currentRound}` : undefined },
  )

async function publish(c: Container, matchId: string, events: Event[]) {
  for (const e of events) await c.realtime.publish(room(matchId), e.event, e.data).catch((err) => c.log.warn({ err, matchId }, "realtime publish failed"))
}

async function activeMatchOf(db: DbOrTx, userId: string) {
  const [m] = await db
    .select({ id: duelMatches.id })
    .from(duelMatches)
    .where(and(eq(duelMatches.status, "active"), or(eq(duelMatches.playerA, userId), eq(duelMatches.playerB, userId))))
    .limit(1)
  return m?.id ?? null
}

/**
 * Pairs a queued player with the closest-rated opponent inside their window. Both queue rows
 * are locked with SKIP LOCKED, so two concurrent matchers can't take the same player.
 */
async function tryMatch(c: Container, userId: string): Promise<DuelMatch | null> {
  return c.db.transaction(async (tx) => {
    const [me] = await tx.select().from(duelQueue).where(eq(duelQueue.userId, userId)).for("update", { skipLocked: true })
    if (!me) return null
    const window = matchWindow((Date.now() - me.enqueuedAt.getTime()) / 1000)
    const [opp] = await tx
      .select()
      .from(duelQueue)
      .where(and(ne(duelQueue.userId, userId), sql`abs(${duelQueue.rating} - ${me.rating}) <= ${window}`))
      .orderBy(sql`abs(${duelQueue.rating} - ${me.rating})`, asc(duelQueue.enqueuedAt))
      .limit(1)
      .for("update", { skipLocked: true })
    if (!opp) return null
    await tx.delete(duelQueue).where(or(eq(duelQueue.userId, me.userId), eq(duelQueue.userId, opp.userId)))
    const seed = newSeed()
    const startsAt = new Date(Date.now() + DUEL_TIMING.countdownMs)
    const [m] = await tx
      .insert(duelMatches)
      .values({
        // The longer-waiting player is A; both get the same seed, so the same questions.
        playerA: opp.userId,
        playerB: me.userId,
        game: GAME_CODES[crypto.randomInt(GAME_CODES.length)],
        seed,
        difficulty: DUEL_DIFFICULTY,
        rounds: DUEL_ROUNDS,
        roundStartsAt: startsAt,
        roundDeadline: new Date(startsAt.getTime() + ROUND_LIMIT_MS),
      })
      .returning()
    return m
  })
}

async function queueStatus(c: Container, userId: string) {
  const r = ratingView(await ratingOf(c.db, userId))
  const active = await activeMatchOf(c.db, userId)
  if (active) return { status: "matched" as const, matchId: active, waitingSeconds: 0, rating: r }
  const [q] = await c.db.select().from(duelQueue).where(eq(duelQueue.userId, userId))
  if (!q) return { status: "idle" as const, matchId: null, waitingSeconds: 0, rating: r }
  const m = await tryMatch(c, userId)
  if (m) {
    await scheduleTick(c, m)
    await publish(c, m.id, [{ event: "round", data: { round: 1, startsAt: m.roundStartsAt.toISOString() } }])
    return { status: "matched" as const, matchId: m.id, waitingSeconds: 0, rating: r }
  }
  return { status: "queued" as const, matchId: null, waitingSeconds: Math.round((Date.now() - q.enqueuedAt.getTime()) / 1000), rating: r }
}

/** Closes the current round: fills in misses, then starts the next round or finishes the match. */
async function advance(c: Container, tx: DbOrTx, m: DuelMatch, now: Date): Promise<{ match: DuelMatch; events: Event[] }> {
  const answered = await tx
    .select({ userId: duelAnswers.userId })
    .from(duelAnswers)
    .where(and(eq(duelAnswers.matchId, m.id), eq(duelAnswers.round, m.currentRound)))
  const have = new Set(answered.map((a) => a.userId))
  for (const userId of [m.playerA, m.playerB]) {
    if (!have.has(userId)) await tx.insert(duelAnswers).values({ matchId: m.id, round: m.currentRound, userId, answer: null, correct: false, timeMs: ROUND_LIMIT_MS, points: 0 }).onConflictDoNothing()
  }
  if (m.currentRound >= m.rounds) return finish(c, tx, m, now)
  const startsAt = new Date(now.getTime() + DUEL_TIMING.revealMs)
  const [next] = await tx
    .update(duelMatches)
    .set({ currentRound: m.currentRound + 1, roundStartsAt: startsAt, roundDeadline: new Date(startsAt.getTime() + ROUND_LIMIT_MS) })
    .where(eq(duelMatches.id, m.id))
    .returning()
  return { match: next, events: [{ event: "round", data: { round: next.currentRound, startsAt: startsAt.toISOString() } }] }
}

/**
 * Ends a match: timing checks on both players, the winner by score (a flagged player
 * forfeits), Glicko-2 updates for both ratings, and ledger points.
 */
async function finish(c: Container, tx: DbOrTx, m: DuelMatch, now: Date): Promise<{ match: DuelMatch; events: Event[] }> {
  const answers = await tx.select().from(duelAnswers).where(eq(duelAnswers.matchId, m.id))
  const of = (userId: string) => answers.filter((a) => a.userId === userId)
  // Missed rounds carry no timing signal.
  const flagsOf = (userId: string) => timingFlags(of(userId).filter((a) => a.answer !== null))
  const flagsA = flagsOf(m.playerA)
  const flagsB = flagsOf(m.playerB)
  const scoreA = of(m.playerA).reduce((n, a) => n + a.points, 0)
  const scoreB = of(m.playerB).reduce((n, a) => n + a.points, 0)

  let outcome: number | null // 1 = A wins, 0.5 draw, 0 = B wins, null = no contest
  if (flagsA.length && flagsB.length) outcome = null
  else if (flagsA.length) outcome = 0
  else if (flagsB.length) outcome = 1
  else outcome = scoreA === scoreB ? 0.5 : scoreA > scoreB ? 1 : 0
  if (flagsA.length || flagsB.length) c.log.warn({ matchId: m.id, flagsA, flagsB }, "duel flagged")
  // Nobody answered anything: no rating change.
  if (answers.every((a) => a.answer === null)) outcome = null

  let deltaA: number | null = null
  let deltaB: number | null = null
  if (outcome !== null) {
    const [ra, rb] = [await ratingOf(tx, m.playerA), await ratingOf(tx, m.playerB)]
    const next = rateDuel(ra as Rating, rb as Rating, outcome)
    deltaA = next.a.rating - ra.rating
    deltaB = next.b.rating - rb.rating
    for (const [userId, r, won] of [
      [m.playerA, next.a, outcome === 1],
      [m.playerB, next.b, outcome === 0],
    ] as const) {
      await tx
        .insert(ratings)
        .values({ userId, rating: r.rating, rd: r.rd, vol: r.vol, games: 1, wins: won ? 1 : 0 })
        .onConflictDoUpdate({
          target: ratings.userId,
          set: { rating: r.rating, rd: r.rd, vol: r.vol, games: sql`${ratings.games} + 1`, wins: sql`${ratings.wins} + ${won ? 1 : 0}`, updatedAt: now },
        })
      if (won) await unlockEventAchievement(tx, userId, "duel_first_win", now)
    }
    const bonus = (won: boolean, draw: boolean) => (won ? 25 : draw ? 10 : 5)
    if (!flagsA.length) await award(tx, m.playerA, "game", `duel:${m.id}`, Math.floor(scoreA / 10) + bonus(outcome === 1, outcome === 0.5), now)
    if (!flagsB.length) await award(tx, m.playerB, "game", `duel:${m.id}`, Math.floor(scoreB / 10) + bonus(outcome === 0, outcome === 0.5), now)
  }
  const winner = outcome === 1 ? m.playerA : outcome === 0 ? m.playerB : null
  const [done] = await tx
    .update(duelMatches)
    .set({ status: "finished", scoreA, scoreB, winner, ratingDeltaA: deltaA, ratingDeltaB: deltaB, flagsA, flagsB, finishedAt: now })
    .where(eq(duelMatches.id, m.id))
    .returning()
  return { match: done, events: [{ event: "finished", data: { winner: winner ? (winner === m.playerA ? "a" : "b") : null } }] }
}

async function loadMatch(c: Container, matchId: string, userId: string) {
  const [m] = await c.db.select().from(duelMatches).where(eq(duelMatches.id, matchId))
  if (!m || (m.playerA !== userId && m.playerB !== userId)) throw notFound("No such duel")
  return m
}

export async function duelView(c: Container, m: DuelMatch, userId: string): Promise<DuelView> {
  const game = gameOr404(m.game)
  const meIsA = m.playerA === userId
  const oppId = meIsA ? m.playerB : m.playerA
  const people = await c.db.select({ id: users.id, login: users.login, avatarUrl: users.avatarUrl }).from(users).where(or(eq(users.id, m.playerA), eq(users.id, m.playerB)))
  const answers = await c.db.select().from(duelAnswers).where(eq(duelAnswers.matchId, m.id)).orderBy(asc(duelAnswers.round))
  const now = new Date()
  const finished = m.status !== "active"
  const started = now >= m.roundStartsAt
  const player = async (id: string) => {
    const p = people.find((x) => x.id === id)
    const mine = answers.filter((a) => a.userId === id)
    return {
      login: p?.login ?? "unknown",
      avatarUrl: p?.avatarUrl ?? null,
      score: mine.reduce((n, a) => n + a.points, 0),
      answered: !finished && mine.some((a) => a.round === m.currentRound),
      rating: Math.round((await ratingOf(c.db, id)).rating),
    }
  }
  // The right answer is revealed only for rounds that are closed.
  const closed = finished ? m.rounds : m.currentRound - 1
  const history = Array.from({ length: closed }, (_, i) => {
    const round = i + 1
    const a = answers.find((x) => x.round === round && x.userId === userId)
    const b = answers.find((x) => x.round === round && x.userId === oppId)
    return {
      round,
      correctIndex: check(game, roundSeed(m.seed, round), m.difficulty, -1).correctIndex,
      yours: a?.answer ?? null,
      theirs: b?.answer ?? null,
      yourPoints: a?.points ?? 0,
      theirPoints: b?.points ?? 0,
    }
  })
  const result =
    m.status !== "finished" ? null : m.winner === null ? (m.ratingDeltaA === null ? null : "draw") : m.winner === userId ? "win" : "loss"
  return {
    id: m.id,
    game: gameInfo(game),
    status: m.status,
    round: m.currentRound,
    rounds: m.rounds,
    question: !finished && started ? generate(game, roundSeed(m.seed, m.currentRound), m.difficulty) : null,
    roundStartsAt: m.roundStartsAt.toISOString(),
    deadline: m.roundDeadline.toISOString(),
    serverTime: now.toISOString(),
    you: await player(userId),
    opponent: await player(oppId),
    history,
    result,
    ratingDelta: meIsA ? m.ratingDeltaA : m.ratingDeltaB,
  }
}

/** One answer in a duel. When both players have answered, the round closes right away. */
async function duelAnswer(c: Container, matchId: string, userId: string, round: number, answer: number | null) {
  const out = await c.db.transaction(async (tx) => {
    const [m] = await tx.select().from(duelMatches).where(eq(duelMatches.id, matchId)).for("update")
    if (!m || (m.playerA !== userId && m.playerB !== userId)) throw notFound("No such duel")
    if (m.status !== "active") throw new ApiError(409, "conflict", "This duel is over")
    if (round !== m.currentRound) throw new ApiError(409, "conflict", `Round ${round} is not the current round (${m.currentRound})`)
    const now = new Date()
    if (now < m.roundStartsAt) throw new ApiError(409, "conflict", "The round hasn't started yet")
    const timeMs = now.getTime() - m.roundStartsAt.getTime()
    const late = now.getTime() > m.roundDeadline.getTime() + GRACE_MS
    const game = gameOr404(m.game)
    const correct = !late && answer !== null && check(game, roundSeed(m.seed, round), m.difficulty, answer).correct
    // Streak: consecutive correct answers by this player in the rounds before this one.
    const prior = await tx.select({ correct: duelAnswers.correct }).from(duelAnswers).where(and(eq(duelAnswers.matchId, m.id), eq(duelAnswers.userId, userId))).orderBy(asc(duelAnswers.round))
    let streak = 0
    for (const p of prior) streak = p.correct ? streak + 1 : 0
    const points = score({ correct, timeMs: Math.min(timeMs, ROUND_LIMIT_MS), streak, difficulty: m.difficulty, limitMs: ROUND_LIMIT_MS })
    const inserted = await tx
      .insert(duelAnswers)
      .values({ matchId: m.id, round, userId, answer: late ? null : answer, correct, timeMs: Math.min(timeMs, ROUND_LIMIT_MS + GRACE_MS), points })
      .onConflictDoNothing()
      .returning({ round: duelAnswers.round })
    if (!inserted.length) throw new ApiError(409, "conflict", "You already answered this round")
    const events: Event[] = [{ event: "answered", data: { round, player: userId === m.playerA ? "a" : "b" } }]
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(duelAnswers).where(and(eq(duelAnswers.matchId, m.id), eq(duelAnswers.round, round)))
    let match = m
    if (n >= 2 || late) {
      const r = await advance(c, tx, m, now)
      match = r.match
      events.push(...r.events)
    }
    return { match, events, correct, points, late }
  })
  if (out.match.status === "active" && out.match.currentRound !== round) await scheduleTick(c, out.match)
  await publish(c, matchId, out.events)
  return out
}

export function duelRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.duelQueue, async ({ user }) => queueStatus(c, user.id))

  mount(app, c, routes.duelJoin, async ({ user }) => {
    if (!(await activeMatchOf(c.db, user.id))) {
      const r = await ratingOf(c.db, user.id)
      await c.db.insert(duelQueue).values({ userId: user.id, rating: r.rating }).onConflictDoNothing()
    }
    return queueStatus(c, user.id)
  })

  mount(app, c, routes.duelLeave, async ({ user }) => {
    await c.db.delete(duelQueue).where(eq(duelQueue.userId, user.id))
    return queueStatus(c, user.id)
  })

  mount(app, c, routes.duel, async ({ user, params }) => {
    let m = await loadMatch(c, params.id, user.id)
    // Close a round whose deadline passed even if the tick job is late.
    if (m.status === "active" && Date.now() > m.roundDeadline.getTime() + GRACE_MS) m = (await tickMatch(c, m.id, m.currentRound)) ?? m
    return { duel: await duelView(c, m, user.id) }
  })

  mount(app, c, routes.duelAnswer, async ({ user, params, body }) => {
    const r = await duelAnswer(c, params.id, user.id, body.round, body.answer)
    return { correct: r.correct, points: r.points, late: r.late, duel: await duelView(c, r.match, user.id) }
  })

  mount(app, c, routes.duelEvents, async ({ ctx, user, params }) => {
    await loadMatch(c, params.id, user.id)
    return streamSSE(ctx, async (stream) => {
      let closed = false
      const unsubscribe = await c.realtime.subscribe(room(params.id), (e) => {
        if (!closed) void stream.writeSSE({ event: e.event, data: JSON.stringify(e.data) })
      }, user.id)
      stream.onAbort(() => {
        closed = true
      })
      await stream.writeSSE({ event: "ready", data: "{}" })
      // Heartbeats keep proxies from closing the stream; the client refetches on every event.
      while (!closed) {
        await stream.sleep(15_000)
        if (!closed) await stream.writeSSE({ event: "ping", data: "{}" })
      }
      await unsubscribe()
    })
  })
}

/** Closes a round whose deadline passed. No-op if the round already moved on. */
export async function tickMatch(c: Container, matchId: string, round: number): Promise<DuelMatch | null> {
  const out = await c.db.transaction(async (tx) => {
    const [m] = await tx.select().from(duelMatches).where(eq(duelMatches.id, matchId)).for("update")
    if (!m || m.status !== "active" || m.currentRound !== round) return null
    const now = new Date()
    if (now.getTime() < m.roundDeadline.getTime() + GRACE_MS) return { match: m, events: [] as Event[], early: true }
    return { ...(await advance(c, tx, m, now)), early: false }
  })
  if (!out) return null
  // Ran early (clock skew): check again at the deadline. Not deduped, since this job is still active.
  if (out.early) await scheduleTick(c, out.match, false)
  else if (out.match.status === "active") await scheduleTick(c, out.match)
  await publish(c, matchId, out.events)
  return out.match
}

const tickPayload = z.object({ matchId: z.string().uuid(), round: z.number().int().min(1) })

/** games.duel-tick: runs at a round's deadline and closes it, so a silent player can't stall a match. */
export function gamesDuelTickJob(c: Container): JobDefinition<z.infer<typeof tickPayload>> {
  return {
    name: "games.duel-tick",
    schema: tickPayload,
    concurrency: { key: (p) => p.matchId, limit: 1 },
    retry: { attempts: 3, backoff: "fixed", delayMs: 1_000 },
    async handler({ matchId, round }) {
      await tickMatch(c, matchId, round)
    },
  }
}
