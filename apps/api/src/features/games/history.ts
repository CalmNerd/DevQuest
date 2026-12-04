import type { Hono } from "hono"
import { and, desc, eq, isNotNull, sql } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { gameSessions, pointsLedger, ratings } from "@devquest/db"
import { GAMES } from "@devquest/games"
import type { Container } from "../../composition-root"
import { mount, type AppEnv } from "../../http/router"
import { findUser } from "../profile/lookup"
import { notFound } from "../../http/errors"
import { gameInfo } from "./common"
import { PROVISIONAL_BELOW } from "./duels"

/** A player's finished runs (newest first) and totals, for the games page and the profile. */
export function historyRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.userGames, async ({ ctx, params }) => {
    const u = await findUser(c, params.login)
    if (!u) throw notFound("No DevQuest user with that login")
    const finished = and(eq(gameSessions.userId, u.id), isNotNull(gameSessions.finishedAt))

    const [totals] = await c.db
      .select({
        runs: sql<number>`count(*)::int`,
        bestScore: sql<number>`coalesce(max(${gameSessions.score}), 0)::int`,
        correct: sql<number>`coalesce(sum(${gameSessions.correct}), 0)::int`,
        rounds: sql<number>`coalesce(sum(${gameSessions.rounds}), 0)::int`,
        dailyPlayed: sql<number>`count(*) filter (where ${gameSessions.dailyKey} is not null)::int`,
        bestDaily: sql<number | null>`max(${gameSessions.score}) filter (where ${gameSessions.dailyKey} is not null)`,
      })
      .from(gameSessions)
      .where(finished)
    const [earned] = await c.db
      .select({ n: sql<number>`coalesce(sum(${pointsLedger.amount}), 0)::int` })
      .from(pointsLedger)
      .where(and(eq(pointsLedger.userId, u.id), eq(pointsLedger.source, "game")))

    const recent = await c.db
      .select({ s: gameSessions, points: pointsLedger.amount })
      .from(gameSessions)
      .leftJoin(pointsLedger, and(eq(pointsLedger.userId, gameSessions.userId), eq(pointsLedger.source, "game"), eq(pointsLedger.ref, sql`'game:' || ${gameSessions.id}::text`)))
      .where(finished)
      .orderBy(desc(gameSessions.finishedAt))
      .limit(10)

    const [r] = await c.db.select().from(ratings).where(eq(ratings.userId, u.id))
    ctx.header("Cache-Control", "private, no-store")
    return {
      stats: {
        runs: totals.runs,
        bestScore: totals.bestScore,
        correctPercent: totals.rounds ? Math.round((totals.correct / totals.rounds) * 100) : 0,
        pointsEarned: earned.n,
        dailyPlayed: totals.dailyPlayed,
        bestDaily: totals.bestDaily === null ? null : Number(totals.bestDaily),
      },
      rating: r ? { rating: Math.round(r.rating), rd: Math.round(r.rd), games: r.games, wins: r.wins, provisional: r.games < PROVISIONAL_BELOW } : null,
      recent: recent.flatMap(({ s, points }) => {
        const game = GAMES[s.game]
        if (!game || !s.finishedAt) return []
        return [
          {
            id: s.id,
            game: gameInfo(game),
            mode: s.mode === "daily" ? ("daily" as const) : ("solo" as const),
            score: s.score,
            correct: s.correct,
            rounds: s.rounds,
            finishedAt: s.finishedAt.toISOString(),
            pointsAwarded: points ?? 0,
            flagged: s.flags.length > 0,
          },
        ]
      }),
    }
  })
}
