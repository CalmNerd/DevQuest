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

export type User = typeof users.$inferSelect
export type GithubAccount = typeof githubAccounts.$inferSelect
export type Session = typeof sessions.$inferSelect
