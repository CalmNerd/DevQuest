import type { Hono } from "hono"
import { z } from "zod"
import { and, asc, count, desc, eq, gte, isNotNull, like, sql } from "drizzle-orm"
import { routes, type GameSessionView } from "@devquest/contracts"
import { dailySeeds, gameAnswers, gameSessions, pointsLedger, users, type GameSession } from "@devquest/db"
import { check, GAME_CODES, GAMES, generate, roundSeed, score, timingFlags } from "@devquest/games"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { ApiError, notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { award, gameInfo, gameOr404, GRACE_MS, isUniqueViolation, newSeed, ROUND_LIMIT_MS, utcDay, type DbOrTx } from "./common"

export const SESSION_ROUNDS = 10
/** Solo runs pay points for the first few runs a day; after that they are practice. */
export const SOLO_PAID_RUNS_PER_DAY = 5

/** The day's challenge: same game, seed and difficulty for everyone. Created on demand if the job hasn't run. */
export async function dailyFor(c: Container, day: string) {
  const index = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000)
  await c.db
    .insert(dailySeeds)
    .values({ day, game: GAME_CODES[index % GAME_CODES.length], seed: newSeed(), difficulty: 2 })
    .onConflictDoNothing()
  const [row] = await c.db.select().from(dailySeeds).where(eq(dailySeeds.day, day))
  return row
}

async function pointsFor(c: Container, s: GameSession): Promise<number | null> {
  if (!s.finishedAt) return null
  const [row] = await c.db
    .select({ amount: pointsLedger.amount })
    .from(pointsLedger)
    .where(and(eq(pointsLedger.userId, s.userId), eq(pointsLedger.source, "game"), eq(pointsLedger.ref, `game:${s.id}`)))
  return row?.amount ?? 0
}

export async function sessionView(c: Container, s: GameSession): Promise<GameSessionView> {
  const game = gameOr404(s.game)
  const finished = !!s.finishedAt
  return {
    id: s.id,
    game: gameInfo(game),
    mode: s.mode === "daily" ? "daily" : "solo",
    difficulty: s.difficulty,
    rounds: s.rounds,
    round: Math.min(s.currentRound, s.rounds),
    question: finished ? null : generate(game, roundSeed(s.seed, s.currentRound), s.difficulty),
    deadline: finished ? null : new Date(s.roundIssuedAt.getTime() + ROUND_LIMIT_MS).toISOString(),
    limitMs: ROUND_LIMIT_MS,
    score: s.score,
    correct: s.correct,
    streak: s.streak,
    finished,
    pointsAwarded: await pointsFor(c, s),
    flags: s.flags,
  }
}

/** Ledger points for a finished run. Flagged runs earn nothing. */
async function finishRun(c: Container, tx: DbOrTx, s: GameSession, now: Date): Promise<string[]> {
  const answers = await tx.select({ timeMs: gameAnswers.timeMs, correct: gameAnswers.correct }).from(gameAnswers).where(eq(gameAnswers.sessionId, s.id))
  const flags = timingFlags(answers)
  let amount = 0
  if (!flags.length) {
    if (s.mode === "daily") amount = Math.floor(s.score / 5)
    else {
      const [{ n }] = await tx
        .select({ n: count() })
        .from(pointsLedger)
        .where(and(eq(pointsLedger.userId, s.userId), eq(pointsLedger.source, "game"), like(pointsLedger.ref, "game:%"), gte(pointsLedger.occurredAt, new Date(`${utcDay(now)}T00:00:00Z`))))
      if (n < SOLO_PAID_RUNS_PER_DAY) amount = Math.floor(s.score / 10)
    }
  }
  if (flags.length) c.log.warn({ sessionId: s.id, userId: s.userId, flags }, "game run flagged")
  await award(tx, s.userId, "game", `game:${s.id}`, amount, now)
  return flags
}

/**
 * Records one answer, or a miss when `answer` is null or the deadline passed. The round is
 * regenerated from the seed to check it: the client never had the answer.
 */
async function recordAnswer(c: Container, sessionId: string, userId: string, round: number, answer: number | null) {
  return c.db.transaction(async (tx) => {
    const [s] = await tx.select().from(gameSessions).where(and(eq(gameSessions.id, sessionId), eq(gameSessions.userId, userId))).for("update")
    if (!s) throw notFound("No such game")
    if (s.finishedAt) throw new ApiError(409, "conflict", "This game is over")
    if (round !== s.currentRound) throw new ApiError(409, "conflict", `Round ${round} is not the current round (${s.currentRound})`)
    const game = gameOr404(s.game)
    const now = new Date()
    const timeMs = now.getTime() - s.roundIssuedAt.getTime()
    const late = timeMs > ROUND_LIMIT_MS + GRACE_MS
    const result = check(game, roundSeed(s.seed, round), s.difficulty, answer ?? -1)
    const correct = !late && answer !== null && result.correct
    const points = score({ correct, timeMs: Math.min(timeMs, ROUND_LIMIT_MS), streak: s.streak, difficulty: s.difficulty, limitMs: ROUND_LIMIT_MS })
    await tx.insert(gameAnswers).values({ sessionId: s.id, round, answer: late ? null : answer, correct, timeMs: Math.min(timeMs, 2_147_000_000), points })
    const last = round >= s.rounds
    const [next] = await tx
      .update(gameSessions)
      .set({
        score: s.score + points,
        correct: s.correct + (correct ? 1 : 0),
        streak: correct ? s.streak + 1 : 0,
        currentRound: round + 1,
        roundIssuedAt: now,
        finishedAt: last ? now : null,
      })
      .where(eq(gameSessions.id, s.id))
      .returning()
    let final = next
    if (last) {
      const flags = await finishRun(c, tx, next, now)
      if (flags.length) [final] = await tx.update(gameSessions).set({ flags }).where(eq(gameSessions.id, s.id)).returning()
    }
    return { session: final, correct, points, late, correctIndex: result.correctIndex, explanation: result.detail ?? null }
  })
}

export function sessionRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.games, async ({ ctx }) => {
    ctx.header("Cache-Control", "public, s-maxage=300")
    return { games: Object.values(GAMES).map(gameInfo) }
  })

  mount(app, c, routes.gameStart, async ({ user, body }) => {
    if (body.mode === "daily") {
      const day = utcDay()
      const daily = await dailyFor(c, day)
      const [existing] = await c.db.select().from(gameSessions).where(and(eq(gameSessions.userId, user.id), eq(gameSessions.dailyKey, day)))
      if (existing?.finishedAt) throw new ApiError(409, "conflict", "You already played today's challenge")
      if (existing) return { session: await sessionView(c, existing) }
      try {
        const [s] = await c.db
          .insert(gameSessions)
          .values({ userId: user.id, game: daily.game, mode: "daily", seed: daily.seed, difficulty: daily.difficulty, rounds: SESSION_ROUNDS, dailyKey: day })
          .returning()
        return { session: await sessionView(c, s) }
      } catch (e) {
        if (isUniqueViolation(e)) throw new ApiError(409, "conflict", "Today's challenge is already started")
        throw e
      }
    }
    if (!body.game) throw new ApiError(400, "bad_request", "Pick a game")
    gameOr404(body.game)
    const [s] = await c.db
      .insert(gameSessions)
      .values({ userId: user.id, game: body.game, mode: "solo", seed: newSeed(), difficulty: body.difficulty ?? 1, rounds: SESSION_ROUNDS })
      .returning()
    return { session: await sessionView(c, s) }
  })

  mount(app, c, routes.gameSession, async ({ user, params }) => {
    let [s] = await c.db.select().from(gameSessions).where(and(eq(gameSessions.id, params.id), eq(gameSessions.userId, user.id)))
    if (!s) throw notFound("No such game")
    // A round left past its deadline counts as missed; the next one starts now.
    if (!s.finishedAt && Date.now() - s.roundIssuedAt.getTime() > ROUND_LIMIT_MS + GRACE_MS) s = (await recordAnswer(c, s.id, user.id, s.currentRound, null)).session
    return { session: await sessionView(c, s) }
  })

  mount(app, c, routes.gameAnswer, async ({ user, params, body }) => {
    const r = await recordAnswer(c, params.id, user.id, body.round, body.answer)
    return { correct: r.correct, correctIndex: r.correctIndex, explanation: r.explanation, points: r.points, late: r.late, session: await sessionView(c, r.session) }
  })

  mount(app, c, routes.gameDaily, async ({ ctx, query }) => {
    const day = query.day ?? utcDay()
    if (day > utcDay()) throw new ApiError(400, "bad_request", "That day hasn't started yet")
    const daily = await dailyFor(c, day)
    const done = and(eq(gameSessions.dailyKey, day), isNotNull(gameSessions.finishedAt), sql`cardinality(${gameSessions.flags}) = 0`)
    const rows = await c.db
      .select({ score: gameSessions.score, correct: gameSessions.correct, login: users.login, name: users.name, avatarUrl: users.avatarUrl })
      .from(gameSessions)
      .innerJoin(users, eq(users.id, gameSessions.userId))
      .where(done)
      .orderBy(desc(gameSessions.score), asc(gameSessions.finishedAt))
      .limit(20)
    const [{ n }] = await c.db.select({ n: count() }).from(gameSessions).where(done)
    ctx.header("Cache-Control", "public, s-maxage=30")
    return {
      day,
      game: gameInfo(gameOr404(daily.game)),
      difficulty: daily.difficulty,
      rounds: SESSION_ROUNDS,
      players: n,
      board: rows.map((r, i) => ({ rank: i + 1, score: r.score, correct: r.correct, user: { login: r.login, name: r.name, avatarUrl: r.avatarUrl } })),
    }
  })
}

const dailyPayload = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })

/** games.daily-seed: at 00:00 UTC, fixes today's and tomorrow's challenge. */
export function gamesDailySeedJob(c: Container): JobDefinition<z.infer<typeof dailyPayload>> {
  return {
    name: "games.daily-seed",
    schema: dailyPayload,
    concurrency: { limit: 1 },
    async handler({ day }, ctx) {
      const today = day ?? utcDay()
      const tomorrow = utcDay(new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000))
      for (const d of [today, tomorrow]) await dailyFor(c, d)
      ctx.log.info(`games.daily-seed ready for ${today} and ${tomorrow}`)
    },
  }
}
