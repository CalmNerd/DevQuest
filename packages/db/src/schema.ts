import { sql } from "drizzle-orm"
import {
  bigint,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  boolean,
  real,
  serial,
} from "drizzle-orm/pg-core"

/**
 * Schema v2. It lives in its own Postgres schema ("dq") next to the old tables in "public",
 * which stay read-only until phase 3 ends. Tables are grouped by the feature that owns them.
 */
export const dq = pgSchema("dq")

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}

// ───────────────────────────── Identity ─────────────────────────────

export const userRole = dq.enum("user_role", ["user", "admin"])
export const accountStatus = dq.enum("github_account_status", ["active", "needs_reauth", "revoked"])

export const users = dq.table(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    githubId: bigint("github_id", { mode: "number" }).notNull(),
    login: text("login").notNull(),
    name: text("name"),
    avatarUrl: text("avatar_url"),
    country: text("country"),
    role: userRole("role").notNull().default("user"),
    showPrivateContributions: boolean("show_private_contributions").notNull().default(false),
    /**
     * False for profiles added by a public lookup (someone searched them): their data comes
     * from shared tokens and they can't sign in as anything yet. Signing in claims the row.
     */
    claimed: boolean("claimed").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_github_id_uq").on(t.githubId), index("users_login_idx").on(sql`lower(${t.login})`)],
)

export const githubAccounts = dq.table(
  "github_accounts",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    githubId: bigint("github_id", { mode: "number" }).notNull(),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }),
    permissions: jsonb("permissions").$type<Record<string, string>>(),
    keyVersion: integer("key_version").notNull(),
    status: accountStatus("status").notNull().default("active"),
    ...timestamps,
  },
  (t) => [index("github_accounts_expires_idx").on(t.expiresAt)],
)

export const sessions = dq.table(
  "sessions",
  {
    /** SHA-256 of the cookie value; the raw id is never stored. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    ipHash: text("ip_hash"),
    ...timestamps,
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
)

// ───────────────────────────── Profile ─────────────────────────────

export interface ProfileStats {
  publicRepos: number
  totalStars: number
  totalForks: number
  totalContributions: number
  pullRequests: number
  reviews: number
  issues: number
  currentStreak: number
  longestStreak: number
  createdAt: string | null
  bio: string | null
  location: string | null
  company: string | null
  blog: string | null
  twitter: string | null
  /** Per-year totals, so incremental syncs only refetch the current year. */
  yearTotals: Record<string, { pullRequests: number; reviews: number; issues: number }>
}

export const profileSnapshots = dq.table("profile_snapshots", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
  stats: jsonb("stats").$type<ProfileStats>().notNull(),
  followers: integer("followers").notNull().default(0),
  stars: integer("stars").notNull().default(0),
  repos: integer("repos").notNull().default(0),
  topLanguages: jsonb("top_languages").$type<{ name: string; bytes: number }[]>().notNull().default([]),
  ...timestamps,
})

export const contributionDays = dq.table(
  "contribution_days",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    count: integer("count").notNull(),
    /** Contributions to private repos, only when the user granted that; never shown publicly unless opted in. */
    privateCount: integer("private_count").notNull().default(0),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] }), index("contribution_days_date_idx").on(t.date)],
)

/**
 * One row per user per day with that day's last synced followers, stars and repos, so
 * period leaderboards can rank what was gained in a day, week, month or year.
 */
export const profileStatHistory = dq.table(
  "profile_stat_history",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    followers: integer("followers").notNull().default(0),
    stars: integer("stars").notNull().default(0),
    repos: integer("repos").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] }), index("profile_stat_history_date_idx").on(t.date)],
)

export const syncState = dq.table("sync_state", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  lastFullSync: timestamp("last_full_sync", { withTimezone: true }),
  lastIncremental: timestamp("last_incremental", { withTimezone: true }),
  cursor: text("cursor"),
  error: text("error"),
  ...timestamps,
})

// ───────────────────────────── Points ─────────────────────────────

export const pointsSource = dq.enum("points_source", ["github", "achievement", "game", "gsoc"])

export const pointsLedger = dq.table(
  "points_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: pointsSource("source").notNull(),
    amount: integer("amount").notNull(),
    /** Idempotency reference, e.g. 'contrib:2026-12-03'. */
    ref: text("ref").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("points_ledger_ref_uq").on(t.userId, t.source, t.ref), index("points_ledger_time_idx").on(t.occurredAt)],
)

export const userAchievements = dq.table(
  "user_achievements",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    level: integer("level").notNull().default(1),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.code] })],
)

// ───────────────────────────── Leaderboard ─────────────────────────────

/** Materialised board rows, written by leaderboard.refresh through the Leaderboard port. */
export const lbEntries = dq.table(
  "lb_entries",
  {
    metric: text("metric").notNull(),
    periodKey: text("period_key").notNull(),
    scope: text("scope").notNull(),
    userId: text("user_id").notNull(),
    value: bigint("value", { mode: "number" }).notNull(),
    rank: integer("rank").notNull(),
  },
  (t) => [primaryKey({ columns: [t.metric, t.periodKey, t.scope, t.userId] }), index("lb_entries_rank_idx").on(t.metric, t.periodKey, t.scope, t.rank)],
)

/** Boards frozen when their period ends: past winners and rank-change arrows. */
export const lbArchive = dq.table(
  "lb_archive",
  {
    metric: text("metric").notNull(),
    periodKey: text("period_key").notNull(),
    scope: text("scope").notNull(),
    userId: text("user_id").notNull(),
    value: bigint("value", { mode: "number" }).notNull(),
    rank: integer("rank").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.metric, t.periodKey, t.scope, t.userId] }), index("lb_archive_rank_idx").on(t.metric, t.periodKey, t.scope, t.rank)],
)

// ───────────────────────────── Platform ─────────────────────────────

export const featureFlags = dq.table("feature_flags", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  description: text("description"),
  ...timestamps,
})

export const jobRunStatus = dq.enum("job_run_status", ["running", "succeeded", "failed"])

export const jobRuns = dq.table(
  "job_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    job: text("job").notNull(),
    jobId: text("job_id"),
    status: jobRunStatus("status").notNull(),
    attempt: integer("attempt").notNull().default(1),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    error: text("error"),
  },
  (t) => [index("job_runs_job_idx").on(t.job, t.startedAt)],
)

export const sourceHealth = dq.table("source_health", {
  source: text("source").primaryKey(),
  lastOk: timestamp("last_ok", { withTimezone: true }),
  lastError: text("last_error"),
  lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
  ...timestamps,
})

// ───────────────────────────── Discovery: GSoC ─────────────────────────────

export const gsocOrgs = dq.table(
  "gsoc_orgs",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    url: text("url"),
    imageUrl: text("image_url"),
    imageBackgroundColor: text("image_background_color"),
    category: text("category"),
    topics: text("topics").array().notNull().default(sql`'{}'::text[]`),
    technologies: text("technologies").array().notNull().default(sql`'{}'::text[]`),
    /** Extra links from the latest year (ideas, guide, mailing list, socials). */
    links: jsonb("links").$type<Record<string, string>>().notNull().default({}),
    /** GitHub org that links GSoC to repos and issues. Auto-mapped from links; admins can correct it. */
    githubOrg: text("github_org"),
    githubOrgSource: text("github_org_source").$type<"auto" | "admin">(),
    ...timestamps,
  },
  (t) => [uniqueIndex("gsoc_orgs_slug_uq").on(t.slug), uniqueIndex("gsoc_orgs_name_uq").on(t.name), index("gsoc_orgs_github_org_idx").on(sql`lower(${t.githubOrg})`)],
)

export const gsocOrgYears = dq.table(
  "gsoc_org_years",
  {
    orgId: integer("org_id")
      .notNull()
      .references(() => gsocOrgs.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    projectsCount: integer("projects_count").notNull().default(0),
    projectsUrl: text("projects_url"),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.year] }), index("gsoc_org_years_year_idx").on(t.year)],
)

export const gsocProjects = dq.table(
  "gsoc_projects",
  {
    id: text("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => gsocOrgs.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    title: text("title").notNull(),
    shortDescription: text("short_description").notNull().default(""),
    description: text("description").notNull().default(""),
    studentName: text("student_name"),
    codeUrl: text("code_url"),
    projectUrl: text("project_url"),
  },
  (t) => [index("gsoc_projects_org_year_idx").on(t.orgId, t.year)],
)

// ───────────────────────────── Discovery: repos ─────────────────────────────

export const repos = dq.table(
  "repos",
  {
    id: bigint("id", { mode: "number" }).primaryKey(),
    fullName: text("full_name").notNull(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    language: text("language"),
    topics: text("topics").array().notNull().default(sql`'{}'::text[]`),
    license: text("license"),
    stars: integer("stars").notNull().default(0),
    forks: integer("forks").notNull().default(0),
    openIssues: integer("open_issues").notNull().default(0),
    /** Open beginner issues we hold for this repo, kept by the issues jobs. */
    goodFirstIssues: integer("good_first_issues").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    homepage: text("homepage"),
    ownerAvatarUrl: text("owner_avatar_url"),
    gsocOrgId: integer("gsoc_org_id").references(() => gsocOrgs.id, { onDelete: "set null" }),
    repoCreatedAt: timestamp("repo_created_at", { withTimezone: true }),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    crawledAt: timestamp("crawled_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("repos_full_name_uq").on(sql`lower(${t.fullName})`),
    index("repos_stars_idx").on(t.stars.desc(), t.id),
    index("repos_language_stars_idx").on(t.language, t.stars.desc()),
    index("repos_owner_idx").on(sql`lower(${t.owner})`),
    index("repos_topics_idx").using("gin", t.topics),
    index("repos_gsoc_idx").on(t.gsocOrgId),
    index("repos_pushed_idx").on(t.pushedAt),
  ],
)

/** Daily star counts; trending is the growth over 1, 7 or 30 days. */
export const repoStarHistory = dq.table(
  "repo_star_history",
  {
    repoId: bigint("repo_id", { mode: "number" })
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    stars: integer("stars").notNull(),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.date] }), index("repo_star_history_date_idx").on(t.date)],
)

// ───────────────────────────── Discovery: issues ─────────────────────────────

export const issues = dq.table(
  "issues",
  {
    /** "owner/name#number", lower-cased: stable across sources, some of which have no GitHub id. */
    key: text("key").primaryKey(),
    githubId: bigint("github_id", { mode: "number" }),
    repoFullName: text("repo_full_name").notNull(),
    repoOwner: text("repo_owner").notNull(),
    repoId: bigint("repo_id", { mode: "number" }).references(() => repos.id, { onDelete: "set null" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    state: text("state").$type<"open" | "closed">().notNull().default("open"),
    labels: text("labels").array().notNull().default(sql`'{}'::text[]`),
    difficulty: text("difficulty").$type<"beginner" | "intermediate" | "advanced">(),
    author: text("author"),
    assignees: integer("assignees").notNull().default(0),
    comments: integer("comments").notNull().default(0),
    linkedPr: boolean("linked_pr").notNull().default(false),
    isBounty: boolean("is_bounty").notNull().default(false),
    bountyAmountCents: integer("bounty_amount_cents"),
    bountyCurrency: text("bounty_currency"),
    bountyConfidence: real("bounty_confidence"),
    sources: text("sources").array().notNull().default(sql`'{}'::text[]`),
    issueCreatedAt: timestamp("issue_created_at", { withTimezone: true }),
    issueUpdatedAt: timestamp("issue_updated_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    stateCheckedAt: timestamp("state_checked_at", { withTimezone: true }),
  },
  (t) => [
    index("issues_open_created_idx").on(t.state, t.issueCreatedAt.desc()),
    index("issues_open_updated_idx").on(t.state, t.issueUpdatedAt.desc()),
    index("issues_bounty_idx").on(t.state, t.bountyAmountCents.desc()).where(sql`${t.isBounty}`),
    index("issues_labels_idx").using("gin", t.labels),
    index("issues_repo_idx").on(t.repoId),
    index("issues_owner_idx").on(sql`lower(${t.repoOwner})`),
    index("issues_state_checked_idx").on(t.stateCheckedAt),
    index("issues_first_seen_idx").on(t.firstSeenAt),
  ],
)

/** A user's saved issue filter, with an optional weekly alert of new matches. */
export const savedFilters = dq.table(
  "saved_filters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    query: jsonb("query").$type<Record<string, unknown>>().notNull(),
    alert: text("alert").$type<"none" | "weekly">().notNull().default("none"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }).notNull().defaultNow(),
    newMatches: integer("new_matches").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("saved_filters_user_idx").on(t.userId)],
)

export type GsocOrg = typeof gsocOrgs.$inferSelect
export type Repo = typeof repos.$inferSelect
export type Issue = typeof issues.$inferSelect
export type SavedFilter = typeof savedFilters.$inferSelect

// ───────────────────────────── Games ─────────────────────────────

export const gameMode = dq.enum("game_mode", ["solo", "daily", "duel"])

/** One solo or daily run: a seed and N rounds. Answers are never stored client-side. */
export const gameSessions = dq.table(
  "game_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    game: text("game").notNull(),
    mode: gameMode("mode").notNull(),
    seed: text("seed").notNull(),
    difficulty: integer("difficulty").notNull(),
    rounds: integer("rounds").notNull(),
    currentRound: integer("current_round").notNull().default(1),
    /** When the current round was handed out; its deadline is this plus the time limit. */
    roundIssuedAt: timestamp("round_issued_at", { withTimezone: true }).notNull().defaultNow(),
    score: integer("score").notNull().default(0),
    correct: integer("correct").notNull().default(0),
    streak: integer("streak").notNull().default(0),
    /** "YYYY-MM-DD" for daily runs: one per user per day. */
    dailyKey: text("daily_key"),
    flags: text("flags").array().notNull().default(sql`'{}'::text[]`),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("game_sessions_daily_uq").on(t.userId, t.dailyKey).where(sql`${t.dailyKey} is not null`),
    index("game_sessions_daily_board_idx").on(t.dailyKey, t.score.desc()).where(sql`${t.finishedAt} is not null`),
    index("game_sessions_user_idx").on(t.userId, t.startedAt.desc()),
  ],
)

export const gameAnswers = dq.table(
  "game_answers",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => gameSessions.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    answer: integer("answer"),
    correct: boolean("correct").notNull(),
    timeMs: integer("time_ms").notNull(),
    points: integer("points").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.round] })],
)

/** Daily challenge seed, created at 00:00 UTC and kept secret until the day starts. */
export const dailySeeds = dq.table("daily_seeds", {
  day: text("day").primaryKey(),
  game: text("game").notNull(),
  seed: text("seed").notNull(),
  difficulty: integer("difficulty").notNull().default(2),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

/** Glicko-2 rating for ranked duels. */
export const ratings = dq.table("ratings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  rating: real("rating").notNull().default(1500),
  rd: real("rd").notNull().default(350),
  vol: real("vol").notNull().default(0.06),
  games: integer("games").notNull().default(0),
  wins: integer("wins").notNull().default(0),
  ...timestamps,
})

export const duelQueue = dq.table("duel_queue", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  rating: real("rating").notNull(),
  enqueuedAt: timestamp("enqueued_at", { withTimezone: true }).notNull().defaultNow(),
})

export const duelStatus = dq.enum("duel_status", ["active", "finished", "abandoned"])

export const duelMatches = dq.table(
  "duel_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    game: text("game").notNull(),
    seed: text("seed").notNull(),
    difficulty: integer("difficulty").notNull(),
    rounds: integer("rounds").notNull(),
    playerA: uuid("player_a")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    playerB: uuid("player_b")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: duelStatus("status").notNull().default("active"),
    currentRound: integer("current_round").notNull().default(1),
    roundStartsAt: timestamp("round_starts_at", { withTimezone: true }).notNull(),
    roundDeadline: timestamp("round_deadline", { withTimezone: true }).notNull(),
    scoreA: integer("score_a").notNull().default(0),
    scoreB: integer("score_b").notNull().default(0),
    winner: uuid("winner"),
    ratingDeltaA: real("rating_delta_a"),
    ratingDeltaB: real("rating_delta_b"),
    /** Timing flags per player (anti-cheat); flagged players get no points or rating change. */
    flagsA: text("flags_a").array().notNull().default(sql`'{}'::text[]`),
    flagsB: text("flags_b").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("duel_matches_a_idx").on(t.playerA, t.status), index("duel_matches_b_idx").on(t.playerB, t.status)],
)

export const duelAnswers = dq.table(
  "duel_answers",
  {
    matchId: uuid("match_id")
      .notNull()
      .references(() => duelMatches.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    userId: uuid("user_id").notNull(),
    answer: integer("answer"),
    correct: boolean("correct").notNull(),
    timeMs: integer("time_ms").notNull(),
    points: integer("points").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.round, t.userId] })],
)

// ───────────────────────────── GSoC prep ─────────────────────────────

/** Orgs a user is preparing for, and their activity there (gsoc.track-user). */
export const gsocTargets = dq.table(
  "gsoc_targets",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: integer("org_id")
      .notNull()
      .references(() => gsocOrgs.id, { onDelete: "cascade" }),
    prs: integer("prs").notNull().default(0),
    mergedPrs: integer("merged_prs").notNull().default(0),
    issues: integer("issues").notNull().default(0),
    reviews: integer("reviews").notNull().default(0),
    firstPrAt: timestamp("first_pr_at", { withTimezone: true }),
    trackedAt: timestamp("tracked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.orgId] })],
)

export type GameSession = typeof gameSessions.$inferSelect
export type DuelMatch = typeof duelMatches.$inferSelect

export type User = typeof users.$inferSelect
export type GithubAccount = typeof githubAccounts.$inferSelect
export type Session = typeof sessions.$inferSelect

// ───────────────────────────── Rate limits ─────────────────────────────

/** Fixed-window counters for the Postgres rate limiter, keyed by e.g. `lookup:ip:<hash>`. */
export const rateLimits = dq.table("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
})
