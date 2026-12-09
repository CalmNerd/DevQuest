import { z } from "zod"
import { and, asc, eq, isNull, lt, or, sql } from "drizzle-orm"
import { contributionDays, profileSnapshots, profileStatHistory, syncState, users, type ProfileStats } from "@devquest/db"
import { computeStreaks } from "@devquest/core"
import { fetchViewerProfile, fetchYearContributions, GitHubUserNotFoundError, NeedsReauthError, type Subject } from "@devquest/github"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"

const syncUserPayload = z.object({ userId: z.string().uuid(), full: z.boolean().optional() })

export const SYNC_DEDUPE = (userId: string) => `sync:${userId}`

export interface SyncOptions {
  /** Pull every contribution year, not just the recent ones. */
  full?: boolean
}

/** Contribution years fetched from GitHub at once during a sync. */
const YEAR_CONCURRENCY = 4

/**
 * Pulls a profile, its repos and the contribution calendar into the snapshot tables.
 * Signed-in users are read with their own token (private contributions count); profiles
 * added by a public lookup are read with the shared public tokens.
 */
export async function syncProfile(c: Container, userId: string, opts: SyncOptions = {}) {
  const [u] = await c.db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!u) return
  const [state] = await c.db.select().from(syncState).where(eq(syncState.userId, userId)).limit(1)

  const gh = u.claimed ? await c.broker.githubFor({ kind: "user", userId }) : await c.broker.githubFor({ kind: "app-public" })
  let subject: Subject = u.claimed ? { kind: "viewer" } : { kind: "login", login: u.login }
  let profile
  try {
    profile = await fetchViewerProfile(gh, 10, subject)
  } catch (error) {
    if (!(error instanceof GitHubUserNotFoundError) || u.claimed) throw error
    // Renamed since we stored them: find the new login by the id that never changes.
    const renamed = await gh.request("GET /user/{account_id}", { account_id: u.githubId }).catch(() => null)
    if (!renamed || renamed.data.type !== "User") throw error
    subject = { kind: "login", login: renamed.data.login }
    profile = await fetchViewerProfile(gh, 10, subject)
  }
  if (profile.id !== u.githubId) throw new Error(`GitHub id mismatch for ${u.login}`)

  const now = new Date()
  const thisYear = now.getUTCFullYear()
  // The first sync of anyone (signed in or looked up) pulls their whole history, so the
  // profile, hover card, leaderboards and power level all start from the same complete data.
  const isFull = opts.full || !state?.lastFullSync
  const years = isFull ? profile.contributionYears : [thisYear, ...(now.getUTCMonth() === 0 ? [thisYear - 1] : [])]

  const previous = await c.db.select({ stats: profileSnapshots.stats }).from(profileSnapshots).where(eq(profileSnapshots.userId, userId)).limit(1)
  const yearTotals: Record<string, { pullRequests: number; reviews: number; issues: number }> = {
    ...((previous[0]?.stats as ProfileStats | undefined)?.yearTotals ?? {}),
  }

  const fetched: { year: number; y: Awaited<ReturnType<typeof fetchYearContributions>> }[] = []
  for (let i = 0; i < years.length; i += YEAR_CONCURRENCY) {
    const batch = years.slice(i, i + YEAR_CONCURRENCY)
    fetched.push(...(await Promise.all(batch.map(async (year) => ({ year, y: await fetchYearContributions(gh, year, subject) })))))
  }
  for (const { year, y } of fetched) {
    yearTotals[String(year)] = { pullRequests: y.pullRequests, reviews: y.reviews, issues: y.issues }
    const rows = y.days.map((d) => ({ userId, date: d.date, count: d.count, syncedAt: now }))
    for (let i = 0; i < rows.length; i += 500) {
      await c.db
        .insert(contributionDays)
        .values(rows.slice(i, i + 500))
        .onConflictDoUpdate({
          target: [contributionDays.userId, contributionDays.date],
          set: { count: sql`excluded.count`, syncedAt: now },
        })
    }
  }

  const allDays = await c.db.select({ date: contributionDays.date, count: contributionDays.count }).from(contributionDays).where(eq(contributionDays.userId, userId))
  const streaks = computeStreaks(allDays, now.toISOString().slice(0, 10))
  const sum = (k: "pullRequests" | "reviews" | "issues") => Object.values(yearTotals).reduce((n, t) => n + t[k], 0)

  const stats: ProfileStats = {
    publicRepos: profile.publicRepos,
    totalStars: profile.totalStars,
    totalForks: profile.totalForks,
    totalContributions: allDays.reduce((n, d) => n + d.count, 0),
    pullRequests: sum("pullRequests"),
    reviews: sum("reviews"),
    issues: sum("issues"),
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
    createdAt: profile.createdAt,
    bio: profile.bio,
    location: profile.location,
    company: profile.company,
    blog: profile.websiteUrl,
    twitter: profile.twitterUsername,
    yearTotals,
  }

  await c.db.transaction(async (tx) => {
    await tx.update(users).set({ login: profile.login, name: profile.name, avatarUrl: profile.avatarUrl, ...(u.country ? {} : { country: profile.location }) }).where(eq(users.id, userId))
    const snap = { syncedAt: now, stats, followers: profile.followers, stars: profile.totalStars, repos: profile.publicRepos, topLanguages: profile.topLanguages }
    await tx.insert(profileSnapshots).values({ userId, ...snap }).onConflictDoUpdate({ target: profileSnapshots.userId, set: { ...snap, updatedAt: now } })
    // Daily history of the snapshot counts, for the stars/followers/repos period leaderboards.
    const day = { followers: profile.followers, stars: profile.totalStars, repos: profile.publicRepos }
    await tx
      .insert(profileStatHistory)
      .values({ userId, date: now.toISOString().slice(0, 10), ...day })
      .onConflictDoUpdate({ target: [profileStatHistory.userId, profileStatHistory.date], set: day })
    const syncSet = { lastIncremental: now, ...(isFull ? { lastFullSync: now } : {}), error: null }
    await tx.insert(syncState).values({ userId, ...syncSet }).onConflictDoUpdate({ target: syncState.userId, set: { ...syncSet, updatedAt: now } })
  })
  await c.cache.invalidateTag(`user:${userId}`)
  return { isFull }
}

/**
 * github.sync-user: runs syncProfile in the background. First run (or full: true) pulls every
 * contribution year; later runs refresh the current year (and last year during January).
 */
export function syncUserJob(c: Container): JobDefinition<z.infer<typeof syncUserPayload>> {
  return {
    name: "github.sync-user",
    schema: syncUserPayload,
    concurrency: { key: (p) => p.userId, limit: 1 },
    retry: { attempts: 3, backoff: "exponential", delayMs: 30_000 },
    timeoutMs: 10 * 60_000,
    async handler({ userId, full }, ctx) {
      try {
        await syncProfile(c, userId, { full })
        await ctx.enqueue("points.apply", { userId }, { dedupeKey: `points:${userId}` })
      } catch (error) {
        if (error instanceof NeedsReauthError) {
          // Not retried: nothing will work until the user signs in again.
          await c.db
            .insert(syncState)
            .values({ userId, error: "needs_reauth" })
            .onConflictDoUpdate({ target: syncState.userId, set: { error: "needs_reauth", updatedAt: new Date() } })
          return
        }
        if (error instanceof GitHubUserNotFoundError) {
          // The account is gone from GitHub. Keep the row; stop retrying.
          await c.db
            .insert(syncState)
            .values({ userId, error: "not_found" })
            .onConflictDoUpdate({ target: syncState.userId, set: { error: "not_found", updatedAt: new Date() } })
          return
        }
        throw error
      }
    },
  }
}

/** github.sync-due: every 30 minutes, fan out sync-user for users not synced in 24 hours, never-synced first. */
export function syncDueJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "github.sync-due",
    schema: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
    concurrency: { limit: 1 },
    async handler(_p, ctx) {
      const cutoff = new Date(Date.now() - 24 * 3600_000)
      const due = await c.db
        .select({ userId: users.id })
        .from(users)
        .leftJoin(syncState, eq(syncState.userId, users.id))
        .where(
          and(
            // Looked-up profiles refresh when someone views them, not on a schedule.
            eq(users.claimed, true),
            or(isNull(syncState.lastIncremental), lt(syncState.lastIncremental, cutoff)),
            or(isNull(syncState.error), sql`${syncState.error} not in ('needs_reauth', 'not_found')`),
          ),
        )
        .orderBy(asc(syncState.lastIncremental))
        .limit(500)
      for (const { userId } of due) await ctx.enqueue("github.sync-user", { userId }, { dedupeKey: SYNC_DEDUPE(userId) })
      ctx.log.info(`github.sync-due queued ${due.length} users`)
    },
  }
}
