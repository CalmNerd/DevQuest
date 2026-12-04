import { z } from "zod"
import { and, eq, isNotNull, lt, ne, or, sql } from "drizzle-orm"
import { githubAccounts, jobRuns, sessions, users } from "@devquest/db"
import { decryptLegacyToken } from "@devquest/github"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { SYNC_DEDUPE } from "../profile/sync"

const empty = z.object({}).passthrough() as unknown as z.ZodType<Record<string, never>>

/** github.refresh-tokens: refresh tokens near expiry and re-encrypt rows on an old key; failures become needs_reauth. */
export function refreshTokensJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "github.refresh-tokens",
    schema: empty,
    concurrency: { limit: 1 },
    async handler(_p, ctx) {
      const soon = new Date(Date.now() + 30 * 60_000)
      const rows = await c.db
        .select({ userId: githubAccounts.userId })
        .from(githubAccounts)
        .where(and(eq(githubAccounts.status, "active"), or(and(isNotNull(githubAccounts.expiresAt), lt(githubAccounts.expiresAt, soon)), ne(githubAccounts.keyVersion, c.cipher.currentVersion))))
        .limit(1000)
      let failed = 0
      for (const { userId } of rows) if (!(await c.broker.refreshIfNeeded(userId))) failed++
      ctx.log.info(`github.refresh-tokens checked ${rows.length}, ${failed} need re-auth`)
    },
  }
}

/** maintenance.cleanup: expired sessions and job runs older than 30 days. */
export function cleanupJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "maintenance.cleanup",
    schema: empty,
    concurrency: { limit: 1 },
    async handler() {
      await c.db.delete(sessions).where(lt(sessions.expiresAt, new Date()))
      await c.db.delete(jobRuns).where(lt(jobRuns.startedAt, new Date(Date.now() - 30 * 86_400_000)))
    },
  }
}

/**
 * backfill.legacy-users (run once from the admin page): copies users who signed in to the
 * old app into schema v2, with their token from the old users table, then queues a full
 * sync that rebuilds contribution_days and the snapshot from GitHub. Needs
 * LEGACY_ENCRYPTION_KEY (the old app's ENCRYPTION_KEY). Users whose token can't be read are
 * skipped; they're imported the next time they sign in.
 */
export function backfillLegacyUsersJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "backfill.legacy-users",
    schema: empty,
    concurrency: { limit: 1 },
    async handler(_p, ctx) {
      const key = c.env.LEGACY_ENCRYPTION_KEY
      if (!key) throw new Error("LEGACY_ENCRYPTION_KEY is not set")
      const legacy = await c.db.execute<{ github_id: string; username: string; name: string | null; profile_image_url: string | null; location: string | null; github_token: string }>(
        sql`select github_id, username, name, profile_image_url, location, github_token from public.users where github_token is not null and github_id is not null`,
      )
      let imported = 0
      let skipped = 0
      for (const row of legacy.rows) {
        let token: string
        try {
          token = decryptLegacyToken(row.github_token, key)
        } catch {
          skipped++
          continue
        }
        const githubId = Number(row.github_id)
        const role = c.env.ADMIN_GITHUB_IDS.includes(String(githubId)) ? ("admin" as const) : ("user" as const)
        const [user] = await c.db
          .insert(users)
          .values({ githubId, login: row.username, name: row.name, avatarUrl: row.profile_image_url, country: row.location, role })
          .onConflictDoUpdate({ target: users.githubId, set: { claimed: true, updatedAt: new Date() } })
          .returning({ id: users.id })
        const [existing] = await c.db.select({ status: githubAccounts.status }).from(githubAccounts).where(eq(githubAccounts.userId, user.id)).limit(1)
        // Never overwrite a newer GitHub App token with an old OAuth App one.
        if (!existing) await c.broker.storeTokens(user.id, { accessToken: token, refreshToken: null, expiresAt: null, refreshExpiresAt: null })
        await ctx.enqueue("github.sync-user", { userId: user.id, full: true }, { dedupeKey: SYNC_DEDUPE(user.id) })
        imported++
      }
      ctx.log.info(`backfill.legacy-users imported ${imported}, skipped ${skipped}`)
    },
  }
}
