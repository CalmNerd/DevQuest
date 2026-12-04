import { z } from "zod"
import { defineRoute } from "./http"

const publicUser = z.object({ login: z.string(), name: z.string().nullable(), avatarUrl: z.string().nullable() })

export const gameInfo = z.object({ code: z.string(), title: z.string(), description: z.string() })

/** A question as the client sees it: never the answer. */
export const gameQuestion = z.object({
  prompt: z.string(),
  code: z.string().optional(),
  language: z.string().optional(),
  choices: z.array(z.string()),
})

export const gameSession = z.object({
  id: z.string().uuid(),
  game: gameInfo,
  mode: z.enum(["solo", "daily"]),
  difficulty: z.number(),
  rounds: z.number(),
  round: z.number(),
  /** Null once the session is finished. */
  question: gameQuestion.nullable(),
  /** ISO time after which the current round counts as missed. */
  deadline: z.string().nullable(),
  limitMs: z.number(),
  score: z.number(),
  correct: z.number(),
  streak: z.number(),
  finished: z.boolean(),
  /** Points added to the ledger when the run finished (0 if over the daily cap or flagged). */
  pointsAwarded: z.number().nullable(),
  flags: z.array(z.string()),
})
export type GameSessionView = z.infer<typeof gameSession>

export const answerResult = z.object({
  correct: z.boolean(),
  correctIndex: z.number(),
  explanation: z.string().nullable(),
  points: z.number(),
  /** True when the answer arrived after the deadline and was counted as missed. */
  late: z.boolean(),
  session: gameSession,
})

export const dailyEntry = z.object({ rank: z.number(), score: z.number(), correct: z.number(), user: publicUser })

export const rating = z.object({ rating: z.number(), rd: z.number(), games: z.number(), wins: z.number(), provisional: z.boolean() })

export const duelPlayer = z.object({
  login: z.string(),
  avatarUrl: z.string().nullable(),
  score: z.number(),
  answered: z.boolean(),
  rating: z.number(),
})

export const duelView = z.object({
  id: z.string().uuid(),
  game: gameInfo,
  status: z.enum(["active", "finished", "abandoned"]),
  round: z.number(),
  rounds: z.number(),
  /** The current question, only once the round has started. */
  question: gameQuestion.nullable(),
  roundStartsAt: z.string(),
  deadline: z.string(),
  serverTime: z.string(),
  you: duelPlayer,
  opponent: duelPlayer,
  /** Rounds already played, with the right answer revealed. */
  history: z.array(z.object({ round: z.number(), correctIndex: z.number(), yours: z.number().nullable(), theirs: z.number().nullable(), yourPoints: z.number(), theirPoints: z.number() })),
  result: z.enum(["win", "loss", "draw"]).nullable(),
  ratingDelta: z.number().nullable(),
})
export type DuelView = z.infer<typeof duelView>

export const queueStatus = z.object({
  status: z.enum(["idle", "queued", "matched"]),
  matchId: z.string().uuid().nullable(),
  waitingSeconds: z.number(),
  rating,
})

export const gsocTarget = z.object({
  org: z.object({ slug: z.string(), name: z.string(), githubOrg: z.string().nullable(), imageUrl: z.string().nullable() }),
  prs: z.number(),
  mergedPrs: z.number(),
  issues: z.number(),
  reviews: z.number(),
  firstPrAt: z.string().nullable(),
  trackedAt: z.string().nullable(),
})

export const gameHistory = z.object({
  stats: z.object({
    runs: z.number(),
    bestScore: z.number(),
    correctPercent: z.number(),
    pointsEarned: z.number(),
    dailyPlayed: z.number(),
    bestDaily: z.number().nullable(),
  }),
  rating: rating.nullable(),
  recent: z.array(
    z.object({
      id: z.string().uuid(),
      game: gameInfo,
      mode: z.enum(["solo", "daily"]),
      score: z.number(),
      correct: z.number(),
      rounds: z.number(),
      finishedAt: z.string(),
      pointsAwarded: z.number(),
      flagged: z.boolean(),
    }),
  ),
})

const gameBody = z.object({
  mode: z.enum(["solo", "daily"]),
  game: z.string().min(1).max(40).optional(),
  difficulty: z.number().int().min(1).max(3).optional(),
})
const idParam = z.object({ id: z.string().uuid() })
const answerBody = z.object({ round: z.number().int().min(1), answer: z.number().int().min(0).max(9).nullable() })

export const gameRoutes = {
  games: defineRoute({ method: "GET", path: "/games", access: "public", feature: "games", response: z.object({ games: z.array(gameInfo) }) }),
  gameStart: defineRoute({ method: "POST", path: "/games/sessions", access: "user", feature: "games", body: gameBody, response: z.object({ session: gameSession }) }),
  gameSession: defineRoute({ method: "GET", path: "/games/sessions/:id", access: "user", feature: "games", params: idParam, response: z.object({ session: gameSession }) }),
  gameAnswer: defineRoute({ method: "POST", path: "/games/sessions/:id/answer", access: "user", feature: "games", params: idParam, body: answerBody, response: answerResult }),
  gameDaily: defineRoute({
    method: "GET",
    path: "/games/daily",
    access: "public",
    feature: "games",
    query: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
    response: z.object({ day: z.string(), game: gameInfo, difficulty: z.number(), rounds: z.number(), players: z.number(), board: z.array(dailyEntry) }),
  }),

  /** A player's finished runs and totals; public, like the rest of a profile. */
  userGames: defineRoute({
    method: "GET",
    path: "/users/:login/games",
    access: "public",
    feature: "games",
    params: z.object({ login: z.string().min(1).max(39) }),
    response: gameHistory,
  }),

  duelQueue: defineRoute({ method: "GET", path: "/duels/queue", access: "user", feature: "games", response: queueStatus }),
  duelJoin: defineRoute({ method: "POST", path: "/duels/queue", access: "user", feature: "games", response: queueStatus }),
  duelLeave: defineRoute({ method: "DELETE", path: "/duels/queue", access: "user", feature: "games", response: queueStatus }),
  duel: defineRoute({ method: "GET", path: "/duels/:id", access: "user", feature: "games", params: idParam, response: z.object({ duel: duelView }) }),
  duelAnswer: defineRoute({
    method: "POST",
    path: "/duels/:id/answer",
    access: "user",
    feature: "games",
    params: idParam,
    body: answerBody,
    response: z.object({ correct: z.boolean(), points: z.number(), late: z.boolean(), duel: duelView }),
  }),
  /** Server-sent events: `round`, `answered`, `finished`. Clients refetch the duel on each. */
  duelEvents: defineRoute({ method: "GET", path: "/duels/:id/events", access: "user", feature: "games", params: idParam, response: z.void() }),

  meGsocTargets: defineRoute({ method: "GET", path: "/me/gsoc/targets", access: "user", feature: "gsoc", response: z.object({ targets: z.array(gsocTarget), maxTargets: z.number() }) }),
  meSetGsocTargets: defineRoute({
    method: "PUT",
    path: "/me/gsoc/targets",
    access: "user",
    feature: "gsoc",
    body: z.object({ orgs: z.array(z.string().min(1).max(200)).max(5) }),
    response: z.object({ targets: z.array(gsocTarget), maxTargets: z.number() }),
  }),
} as const
