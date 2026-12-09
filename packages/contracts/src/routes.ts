import { z } from "zod"
import { defineRoute, page } from "./http"
import { discoveryRoutes } from "./discovery"
import { gameRoutes } from "./games"
import { githubProxyRoutes } from "./github-proxy"

export const meUser = z.object({
  id: z.string().uuid(),
  githubId: z.number(),
  login: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  role: z.enum(["user", "admin"]),
  githubStatus: z.enum(["active", "needs_reauth", "revoked", "missing"]),
  sync: z.object({
    lastFullSync: z.string().nullable(),
    lastIncremental: z.string().nullable(),
    error: z.string().nullable(),
  }),
})
export type MeUser = z.infer<typeof meUser>

export const feature = z.object({ key: z.string(), enabled: z.boolean() })

export const jobRun = z.object({
  id: z.string(),
  job: z.string(),
  status: z.enum(["running", "succeeded", "failed"]),
  attempt: z.number(),
  startedAt: z.string(),
  durationMs: z.number().nullable(),
  error: z.string().nullable(),
})

export const profileSummary = z.object({
  login: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  syncedAt: z.string().nullable(),
  followers: z.number(),
  stars: z.number(),
  repos: z.number(),
  stats: z.record(z.unknown()).nullable(),
  topLanguages: z.array(z.object({ name: z.string(), bytes: z.number() })),
})

export const contributionDay = z.object({ date: z.string(), count: z.number() })

export const achievement = z.object({
  code: z.string(),
  level: z.number(),
  name: z.string(),
  description: z.string(),
  tier: z.string(),
  rarity: z.string(),
  unlockedAt: z.string().nullable(),
  /** Leveled achievements: the current value, the value for the next level and progress toward it. */
  value: z.number().nullable().optional(),
  nextLevelAt: z.number().nullable().optional(),
  progressPercent: z.number().optional(),
  /** "leveled" (stat milestones) or "event" (one-off, like a first duel win). */
  kind: z.enum(["leveled", "event"]).optional(),
})

export const power = z.object({ points: z.number(), level: z.number(), progressPercent: z.number(), pointsToNext: z.number() })

export const leaderboardMetrics = ["points", "contributions", "streak", "stars", "pull_requests", "reviews", "game_rating", "followers", "repos"] as const
export const leaderboardPeriods = ["day", "week", "month", "year", "all", "rolling30"] as const
/**
 * Metrics with no dated history only have an all-time board. Every other metric has daily,
 * weekly, monthly and yearly boards too: points and contributions are summed over the period,
 * streak is the longest run inside it, and stars, followers and repos rank what was gained in it.
 */
export const allTimeOnlyMetrics = ["pull_requests", "reviews", "game_rating"] as const
/** Board scopes: everyone, a top language, or users preparing for GSoC (they picked target orgs). */
export const leaderboardScope = z.string().regex(/^(global|gsoc|language:[\w#+.-]{1,40})$/)

export const leaderboardEntry = z.object({
  rank: z.number(),
  value: z.number(),
  previousRank: z.number().nullable(),
  /** The user's current power level, the same one the profile and hover card show. */
  power: z.object({ points: z.number(), level: z.number() }),
  user: z.object({
    login: z.string(),
    name: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    /** From the latest snapshot, for the row details and hover card. */
    bio: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    followers: z.number().optional(),
    publicRepos: z.number().optional(),
    createdAt: z.string().nullable().optional(),
  }),
})

export const compareSide = z.object({
  login: z.string(),
  name: z.string().nullable(),
  avatar_url: z.string(),
  html_url: z.string(),
  created_at: z.string(),
  points: z.number(),
  powerLevel: z.number(),
  powerProgress: z.number(),
})

export const cardData = z.object({
  login: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  syncedAt: z.string().nullable(),
  stats: z.object({
    contributions: z.number(),
    stars: z.number(),
    followers: z.number(),
    pullRequests: z.number(),
    reviews: z.number(),
    issues: z.number(),
    currentStreak: z.number(),
    longestStreak: z.number(),
  }),
  topLanguages: z.array(z.object({ name: z.string(), bytes: z.number() })),
  power,
  rank: z.object({ points: z.number().nullable(), periodKey: z.string() }),
  achievements: z.array(z.object({ code: z.string(), level: z.number(), name: z.string(), tier: z.string() })),
  /** Ranked duel rating, null until the first duel. */
  game: z.object({ rating: z.number(), games: z.number(), wins: z.number(), rank: z.number().nullable(), bestDaily: z.number().nullable() }).nullable(),
  /** GSoC prep progress over the user's target orgs, null without targets. */
  gsoc: z.object({ orgs: z.array(z.string()), prs: z.number(), mergedPrs: z.number(), issues: z.number(), reviews: z.number() }).nullable(),
})
export type CardData = z.infer<typeof cardData>

/**
 * Route map, first version. Auth's start/callback are browser redirects, not JSON, so they
 * are listed for documentation and access control only.
 */
export const routes = {
  authStart: defineRoute({ method: "GET", path: "/auth/github/start", access: "public", query: z.object({ return: z.string().optional() }), response: z.void() }),
  authCallback: defineRoute({ method: "GET", path: "/auth/github/callback", access: "public", query: z.object({ code: z.string().optional(), state: z.string().optional() }), response: z.void() }),
  logout: defineRoute({ method: "POST", path: "/auth/logout", access: "user", response: z.object({ ok: z.literal(true) }) }),
  me: defineRoute({ method: "GET", path: "/me", access: "user", response: z.object({ user: meUser }) }),
  meSync: defineRoute({ method: "POST", path: "/me/sync", access: "user", response: z.object({ queued: z.boolean() }) }),

  user: defineRoute({
    method: "GET",
    path: "/users/:login",
    access: "public",
    feature: "profile",
    params: z.object({ login: z.string().min(1).max(39) }),
    response: z.object({ profile: profileSummary, power, achievements: z.array(achievement) }),
  }),
  userContributions: defineRoute({
    method: "GET",
    path: "/users/:login/contributions",
    access: "public",
    feature: "profile",
    params: z.object({ login: z.string().min(1).max(39) }),
    query: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
    response: z.object({ days: z.array(contributionDay) }),
  }),

  mePrivacy: defineRoute({
    method: "PATCH",
    path: "/me/privacy",
    access: "user",
    body: z.object({ showPrivateContributions: z.boolean() }),
    response: z.object({ showPrivateContributions: z.boolean() }),
  }),
  compare: defineRoute({
    method: "GET",
    path: "/compare",
    access: "public",
    feature: "profile",
    query: z.object({ a: z.string().min(1).max(39), b: z.string().min(1).max(39) }),
    response: z.object({
      a: compareSide,
      b: compareSide,
      metrics: z.array(z.object({ category: z.string(), label: z.string(), a: z.object({ value: z.number(), level: z.number() }), b: z.object({ value: z.number(), level: z.number() }), winner: z.enum(["a", "b", "tie"]) })),
      wins: z.object({ a: z.number(), b: z.number(), ties: z.number() }),
      winner: z.enum(["a", "b", "tie"]),
    }),
  }),

  leaderboard: defineRoute({
    method: "GET",
    path: "/leaderboards/:metric",
    access: "public",
    feature: "leaderboard",
    params: z.object({ metric: z.enum(leaderboardMetrics) }),
    query: z.object({
      period: z.enum(leaderboardPeriods).default("week"),
      scope: leaderboardScope.default("global"),
      cursor: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(30),
    }),
    response: page(leaderboardEntry).extend({
      periodKey: z.string(),
      previousPeriodKey: z.string().nullable(),
      scope: z.string(),
      /** Everyone on this board. */
      total: z.number(),
      /** When the boards were last rebuilt. */
      updatedAt: z.string().nullable(),
    }),
  }),
  leaderboardMe: defineRoute({
    method: "GET",
    path: "/leaderboards/:metric/me",
    access: "user",
    feature: "leaderboard",
    params: z.object({ metric: z.enum(leaderboardMetrics) }),
    query: z.object({ period: z.enum(leaderboardPeriods).default("week"), scope: z.string().default("global") }),
    response: z.object({ me: leaderboardEntry.nullable(), around: z.array(leaderboardEntry), periodKey: z.string() }),
  }),
  leaderboardArchive: defineRoute({
    method: "GET",
    path: "/leaderboards/:metric/archive",
    access: "public",
    feature: "leaderboard",
    params: z.object({ metric: z.enum(leaderboardMetrics) }),
    query: z.object({ periodKey: z.string().min(3).max(20), scope: z.string().default("global"), limit: z.coerce.number().int().min(1).max(100).default(10) }),
    response: z.object({ items: z.array(leaderboardEntry) }),
  }),

  card: defineRoute({
    method: "GET",
    path: "/cards/:login",
    access: "public",
    feature: "cards",
    params: z.object({ login: z.string().min(1).max(39) }),
    response: z.object({ card: cardData }),
  }),

  features: defineRoute({ method: "GET", path: "/features", access: "public", response: z.object({ features: z.array(feature) }) }),

  adminJobs: defineRoute({ method: "GET", path: "/admin/jobs", access: "admin", response: z.object({ jobs: z.array(z.string()), runs: z.array(jobRun) }) }),
  adminRunJob: defineRoute({
    method: "POST",
    path: "/admin/jobs/:name/run",
    access: "admin",
    params: z.object({ name: z.string() }),
    body: z.record(z.unknown()).optional(),
    response: z.object({ jobId: z.string().nullable() }),
  }),
  adminFlags: defineRoute({ method: "GET", path: "/admin/flags", access: "admin", response: z.object({ flags: z.array(feature.extend({ description: z.string().nullable().optional() })) }) }),
  adminSetFlag: defineRoute({ method: "PATCH", path: "/admin/flags", access: "admin", body: z.object({ key: z.string().min(1), enabled: z.boolean() }), response: z.object({ ok: z.literal(true) }) }),

  ...discoveryRoutes,
  ...gameRoutes,
  ...githubProxyRoutes,
} as const

export type Routes = typeof routes
export type RouteName = keyof Routes
