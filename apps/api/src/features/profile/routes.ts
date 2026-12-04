import type { Context, Hono } from "hono"
import { and, asc, between, eq, sql } from "drizzle-orm"
import { achievement as achievementSchema, routes } from "@devquest/contracts"
import type { z } from "zod"
import { achievementProgress, compareProfiles, EVENT_ACHIEVEMENTS, powerProgress } from "@devquest/core"
import { contributionDays, profileSnapshots, syncState, userAchievements, users, type User } from "@devquest/db"
import { achievementInput, loadSnapshot, totalPoints } from "./metrics"
import type { Container } from "../../composition-root"
import { ApiError, notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { SYNC_DEDUPE } from "./sync"
import { ensureProfile, requester } from "./lookup"

const REFRESH_COOLDOWN_MS = 10 * 60_000

export function profileRoutes(app: Hono<AppEnv>, c: Container) {
  // Anyone on GitHub can be viewed; the first view stores them (see lookup.ts).
  const byLogin = (login: string, ctx: Context<AppEnv>, user: User | null) => ensureProfile(c, login, requester(ctx, user))

  const powerOf = (points: number) => {
    const p = powerProgress(points)
    return { points, level: p.level, progressPercent: p.progressPercent, pointsToNext: p.pointsToNext }
  }

  mount(app, c, routes.user, async ({ ctx, params, user }) => {
    const u = await byLogin(params.login, ctx, user)
    const [snap] = await c.db.select().from(profileSnapshots).where(eq(profileSnapshots.userId, u.id)).limit(1)
    const unlocked = await c.db.select().from(userAchievements).where(eq(userAchievements.userId, u.id))
    const unlockedAt = new Map(unlocked.map((a) => [a.code, a.unlockedAt.toISOString()]))
    // Every leveled achievement, locked ones at level 0, with progress to the next level.
    type Row = z.infer<typeof achievementSchema>
    const achievements: Row[] = achievementProgress(achievementInput(snap)).map((a) => ({
      code: a.code,
      level: a.level,
      name: a.name,
      description: a.description,
      tier: a.tier as string,
      rarity: a.rarity as string,
      unlockedAt: a.level > 0 ? (unlockedAt.get(a.code) ?? null) : null,
      value: a.value,
      nextLevelAt: a.nextLevelAt,
      progressPercent: a.progressPercent,
      kind: "leveled" as const,
    }))
    for (const row of unlocked) {
      const def = EVENT_ACHIEVEMENTS[row.code]
      if (def)
        achievements.push({
          code: row.code,
          level: 1,
          name: def.name,
          description: def.description,
          tier: def.tier,
          rarity: def.rarity,
          unlockedAt: row.unlockedAt.toISOString(),
          value: null,
          nextLevelAt: null,
          progressPercent: 100,
          kind: "event",
        })
    }
    ctx.header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600")
    return {
      power: powerOf(await totalPoints(c, u.id)),
      achievements,
      profile: {
        login: u.login,
        name: u.name,
        avatarUrl: u.avatarUrl,
        syncedAt: snap?.syncedAt.toISOString() ?? null,
        followers: snap?.followers ?? 0,
        stars: snap?.stars ?? 0,
        repos: snap?.repos ?? 0,
        stats: (snap?.stats as unknown as Record<string, unknown> | undefined) ?? null,
        topLanguages: snap?.topLanguages ?? [],
      },
    }
  })

  // Compare reads two snapshots; a login not seen before is looked up once and stored.
  mount(app, c, routes.compare, async ({ ctx, query, user }) => {
    if (query.a.toLowerCase() === query.b.toLowerCase()) throw new ApiError(400, "bad_request", "Pick two different users to compare")
    const side = async (login: string) => {
      const u = await byLogin(login, ctx, user)
      const snap = await loadSnapshot(c, u.id)
      const points = await totalPoints(c, u.id)
      const p = powerProgress(points)
      return {
        input: { ...achievementInput(snap), points },
        summary: {
          login: u.login,
          name: u.name,
          avatar_url: u.avatarUrl ?? `https://avatars.githubusercontent.com/u/${u.githubId}`,
          html_url: `https://github.com/${u.login}`,
          created_at: snap?.stats.createdAt ?? u.createdAt.toISOString(),
          points,
          powerLevel: p.level,
          powerProgress: p.progressPercent,
        },
      }
    }
    // One after the other, so two new logins can't both slip under the rate limit at once.
    const a = await side(query.a)
    const b = await side(query.b)
    ctx.header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600")
    return { a: a.summary, b: b.summary, ...compareProfiles(a.input, b.input) }
  })

  mount(app, c, routes.mePrivacy, async ({ user, body }) => {
    await c.db.update(users).set({ showPrivateContributions: body.showPrivateContributions }).where(eq(users.id, user.id))
    return { showPrivateContributions: body.showPrivateContributions }
  })

  mount(app, c, routes.userContributions, async ({ ctx, params, query, user }) => {
    const span = (Date.parse(query.to) - Date.parse(query.from)) / 86_400_000
    if (!(span >= 0 && span <= 366)) throw new ApiError(400, "bad_request", "Range must be 0–366 days")
    const u = await byLogin(params.login, ctx, user)
    const days = await c.db
      .select({ date: contributionDays.date, count: contributionDays.count })
      .from(contributionDays)
      .where(and(eq(contributionDays.userId, u.id), between(contributionDays.date, query.from, query.to)))
      .orderBy(asc(contributionDays.date))
    ctx.header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600")
    return { days }
  })

  // Refresh button: deduplicated, at most once every 10 minutes per user.
  mount(app, c, routes.meSync, async ({ user }) => {
    const [state] = await c.db.select().from(syncState).where(eq(syncState.userId, user.id)).limit(1)
    if (state?.lastIncremental && Date.now() - state.lastIncremental.getTime() < REFRESH_COOLDOWN_MS) return { queued: false }
    const id = await c.jobs.enqueue("github.sync-user", { userId: user.id }, { dedupeKey: SYNC_DEDUPE(user.id), priority: 10 })
    return { queued: id !== null }
  })
}
