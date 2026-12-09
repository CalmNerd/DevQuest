import crypto from "node:crypto"
import type { Context } from "hono"
import { and, desc, eq, sql } from "drizzle-orm"
import { syncState, users, type User } from "@devquest/db"
import { GitHubUserNotFoundError, NoTokenError } from "@devquest/github"
import type { Container } from "../../composition-root"
import { ApiError, notFound } from "../../http/errors"
import type { AppEnv } from "../../http/router"
import { applyPoints } from "../points/jobs"
import { SYNC_DEDUPE, syncProfile } from "./sync"

/** Profiles looked up by someone who isn't them refresh on view once they're older than this. */
export const LOOKUP_FRESH_MS = 24 * 3600_000
/** GitHub lookups (not DB reads) per hour. */
export const LOOKUP_LIMITS = { anonymous: 10, signedIn: 60, windowSeconds: 3600 }
const NOT_FOUND_TTL_SECONDS = 3600

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i

/** The current row for a login. Logins can be reused after a rename, so a claimed, recently updated row wins. */
export async function findUser(c: Container, login: string): Promise<User | null> {
  const [u] = await c.db
    .select()
    .from(users)
    .where(sql`lower(${users.login}) = lower(${login})`)
    .orderBy(desc(users.claimed), desc(users.updatedAt))
    .limit(1)
  return u ?? null
}

const inflight = new Map<string, Promise<User>>()

export interface Requester {
  user: User | null
  ip: string | undefined
}

/** The web proxy (and server-rendered pages) pass the browser's IP in x-forwarded-for. */
export const requester = (ctx: Context<AppEnv>, user: User | null): Requester => ({ user, ip: ctx.req.header("x-forwarded-for")?.split(",")[0]?.trim() })

/**
 * Any GitHub user can be viewed or compared without signing in. The first view pulls their
 * profile and their whole contribution history from GitHub with the shared public token,
 * scores it, and stores it; every later view reads the database. Stale looked-up profiles are served as
 * they are and refreshed in the background. Only views that reach GitHub are rate limited:
 * strictly per IP when signed out, more loosely per user when signed in.
 */
export async function ensureProfile(c: Container, login: string, who: Requester): Promise<User> {
  if (!LOGIN.test(login)) throw notFound("That isn't a valid GitHub username")
  const existing = await findUser(c, login)
  if (existing) {
    const [state] = await c.db.select().from(syncState).where(eq(syncState.userId, existing.id)).limit(1)
    if (existing.claimed || state?.lastIncremental) {
      const stale = !state?.lastIncremental || Date.now() - state.lastIncremental.getTime() > LOOKUP_FRESH_MS
      // Looked up before lookups pulled the whole history: finish it (the job's first sync is full).
      const partial = !state?.lastFullSync
      if (!existing.claimed && (stale || partial) && state?.error !== "not_found") {
        await c.jobs.enqueue("github.sync-user", { userId: existing.id }, { dedupeKey: SYNC_DEDUPE(existing.id) })
      }
      return existing
    }
    // A looked-up row whose first pull failed: try again below.
  }

  const key = login.toLowerCase()
  if (await c.cache.get<boolean>(`lookup404:${key}`)) throw notFound(`No GitHub user named ${login}`)

  const running = inflight.get(key)
  if (running) return running

  // Registered before any await so concurrent views of the same new login share one pull.
  const work = (async () => {
    const limitKey = who.user
      ? `lookup:user:${who.user.id}`
      : `lookup:ip:${crypto.createHmac("sha256", c.env.SESSION_SECRET).update(who.ip ?? "unknown").digest("hex").slice(0, 32)}`
    const limit = who.user ? LOOKUP_LIMITS.signedIn : LOOKUP_LIMITS.anonymous
    const rl = await c.rateLimiter.consume(limitKey, limit, LOOKUP_LIMITS.windowSeconds)
    if (!rl.allowed) {
      const minutes = Math.max(1, Math.ceil(rl.resetSeconds / 60))
      throw new ApiError(
        429,
        "rate_limited",
        who.user
          ? `You've looked up a lot of new profiles. Try again in ${minutes} min.`
          : `You've looked up ${limit} new profiles this hour. Sign in for more, or try again in ${minutes} min.`,
        { resetSeconds: rl.resetSeconds },
      )
    }
    return lookup(c, login)
  })().finally(() => inflight.delete(key))
  inflight.set(key, work)
  return work
}

async function lookup(c: Container, login: string): Promise<User> {
  let gh
  try {
    gh = await c.broker.githubFor({ kind: "app-public" })
  } catch (error) {
    if (error instanceof NoTokenError) throw notFound(`${login} isn't on DevQuest yet, and looking up new profiles needs a GitHub token on the server (GITHUB_TOKEN).`)
    throw error
  }

  let account
  try {
    account = (await gh.request("GET /users/{username}", { username: login })).data
  } catch (error) {
    if ((error as { status?: number }).status === 404) {
      await c.cache.set(`lookup404:${login.toLowerCase()}`, true, { ttlSeconds: NOT_FOUND_TTL_SECONDS })
      throw notFound(`No GitHub user named ${login}`)
    }
    throw new ApiError(502, "internal", "GitHub didn't answer. Try again in a minute.")
  }
  if (account.type !== "User") throw notFound(`${account.login} is a GitHub ${account.type === "Organization" ? "organization" : "bot"}, not a user`)

  // Same GitHub id under an old login (they renamed): update that row instead of adding one.
  const [u] = await c.db
    .insert(users)
    .values({ githubId: Number(account.id), login: account.login, name: account.name ?? null, avatarUrl: account.avatar_url, country: account.location ?? null, claimed: false })
    .onConflictDoUpdate({ target: users.githubId, set: { login: account.login, avatarUrl: account.avatar_url, updatedAt: new Date() } })
    .returning()

  try {
    // Every contribution year, not a recent window, so a searched profile shows the same
    // complete numbers and power level as everywhere else from the first view.
    await syncProfile(c, u.id, { full: true })
  } catch (error) {
    c.log.warn({ login, err: error instanceof Error ? error.message : error }, "public lookup sync failed")
    if (error instanceof GitHubUserNotFoundError) throw notFound(`No GitHub user named ${login}`)
    throw new ApiError(502, "internal", "Couldn't load that profile from GitHub. Try again in a minute.")
  }
  // Points inline too, so the first view's power level is already the full one.
  try {
    await applyPoints(c, u.id)
  } catch (error) {
    c.log.warn({ login, err: error instanceof Error ? error.message : error }, "public lookup points failed")
    await c.jobs.enqueue("points.apply", { userId: u.id }, { dedupeKey: `points:${u.id}` })
  }
  // Searched profiles join the leaderboards, as before; one rebuild covers a burst of lookups.
  await c.jobs.enqueue("leaderboard.refresh", {}, { dedupeKey: "leaderboard.refresh:lookup", delayMs: 60_000 })
  const [fresh] = await c.db.select().from(users).where(and(eq(users.id, u.id))).limit(1)
  return fresh
}
