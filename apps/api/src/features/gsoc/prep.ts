import type { Hono } from "hono"
import { z } from "zod"
import { and, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { githubOrgFromUrls } from "@devquest/core"
import { gsocOrgs, gsocProjects, gsocTargets, users } from "@devquest/db"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { ApiError } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { award, unlockEventAchievement } from "../games/common"
import { linkReposToGsoc } from "./import"

export const MAX_TARGETS = 5

async function targetsOf(c: Container, userId: string) {
  const rows = await c.db
    .select({ t: gsocTargets, slug: gsocOrgs.slug, name: gsocOrgs.name, githubOrg: gsocOrgs.githubOrg, imageUrl: gsocOrgs.imageUrl })
    .from(gsocTargets)
    .innerJoin(gsocOrgs, eq(gsocOrgs.id, gsocTargets.orgId))
    .where(eq(gsocTargets.userId, userId))
    .orderBy(gsocOrgs.name)
  return {
    maxTargets: MAX_TARGETS,
    targets: rows.map((r) => ({
      org: { slug: r.slug, name: r.name, githubOrg: r.githubOrg, imageUrl: r.imageUrl },
      prs: r.t.prs,
      mergedPrs: r.t.mergedPrs,
      issues: r.t.issues,
      reviews: r.t.reviews,
      firstPrAt: r.t.firstPrAt?.toISOString() ?? null,
      trackedAt: r.t.trackedAt?.toISOString() ?? null,
    })),
  }
}

export function gsocPrepRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.meGsocTargets, async ({ user }) => targetsOf(c, user.id))

  mount(app, c, routes.meSetGsocTargets, async ({ user, body }) => {
    const keys = [...new Set(body.orgs.map((k) => k.toLowerCase()))]
    const orgs = keys.length
      ? await c.db
          .select({ id: gsocOrgs.id })
          .from(gsocOrgs)
          .where(or(inArray(sql`lower(${gsocOrgs.slug})`, keys), inArray(sql`lower(${gsocOrgs.name})`, keys)))
      : []
    if (orgs.length < keys.length) throw new ApiError(400, "bad_request", "Some of those organizations aren't in the GSoC list")
    const ids = orgs.map((o) => o.id)
    await c.db.transaction(async (tx) => {
      await tx.delete(gsocTargets).where(ids.length ? and(eq(gsocTargets.userId, user.id), notInArray(gsocTargets.orgId, ids)) : eq(gsocTargets.userId, user.id))
      if (ids.length) await tx.insert(gsocTargets).values(ids.map((orgId) => ({ userId: user.id, orgId }))).onConflictDoNothing()
    })
    // Targets changed: count activity there now rather than at the next daily run.
    if (ids.length) await c.jobs.enqueue("gsoc.track-user", { userId: user.id }, { dedupeKey: `gsoc-track:${user.id}` })
    return targetsOf(c, user.id)
  })
}

const trackPayload = z.object({ userId: z.string().uuid() })

/**
 * gsoc.track-user: counts a user's PRs, merged PRs, issues and reviews in each target org
 * with GitHub search, using the user's own token (their rate limit, their visibility).
 * The first PR found unlocks the "First PR to a GSoC org" achievement.
 */
export function gsocTrackUserJob(c: Container): JobDefinition<z.infer<typeof trackPayload>> {
  return {
    name: "gsoc.track-user",
    schema: trackPayload,
    concurrency: { key: (p) => p.userId, limit: 1 },
    retry: { attempts: 3, backoff: "exponential", delayMs: 60_000 },
    async handler({ userId }, ctx) {
      const [u] = await c.db.select({ login: users.login }).from(users).where(eq(users.id, userId))
      if (!u) return
      const rows = await c.db
        .select({ orgId: gsocTargets.orgId, githubOrg: gsocOrgs.githubOrg, firstPrAt: gsocTargets.firstPrAt })
        .from(gsocTargets)
        .innerJoin(gsocOrgs, eq(gsocOrgs.id, gsocTargets.orgId))
        .where(eq(gsocTargets.userId, userId))
      if (!rows.length) return
      const gh = await c.broker.githubFor({ kind: "user", userId })
      const search = async (q: string, oldest = false) => {
        const res = await gh.request("GET /search/issues", { q, per_page: 1, ...(oldest ? { sort: "created", order: "asc" } : {}) })
        return { total: res.data.total_count, first: res.data.items[0]?.created_at ?? null }
      }
      const now = new Date()
      for (const r of rows) {
        if (!r.githubOrg) {
          await c.db.update(gsocTargets).set({ trackedAt: now, updatedAt: now }).where(and(eq(gsocTargets.userId, userId), eq(gsocTargets.orgId, r.orgId)))
          continue
        }
        const scope = `org:${r.githubOrg}`
        const prs = await search(`type:pr author:${u.login} ${scope}`, true)
        const merged = await search(`type:pr is:merged author:${u.login} ${scope}`)
        const issues = await search(`type:issue author:${u.login} ${scope}`)
        const reviews = await search(`type:pr reviewed-by:${u.login} -author:${u.login} ${scope}`)
        const firstPrAt = r.firstPrAt ?? (prs.first ? new Date(prs.first) : null)
        await c.db
          .update(gsocTargets)
          .set({ prs: prs.total, mergedPrs: merged.total, issues: issues.total, reviews: reviews.total, firstPrAt, trackedAt: now, updatedAt: now })
          .where(and(eq(gsocTargets.userId, userId), eq(gsocTargets.orgId, r.orgId)))
        if (prs.total > 0) {
          await c.db.transaction(async (tx) => {
            if (await unlockEventAchievement(tx, userId, "gsoc_first_pr", now)) ctx.log.info(`gsoc_first_pr unlocked for ${u.login}`)
          })
        }
        // 10 points per merged PR in a target org (first 50), each paid once.
        for (let n = 1; n <= Math.min(merged.total, 50); n++) await award(c.db, userId, "gsoc", `gsoc:${r.orgId}:merged:${n}`, 10, now)
      }
    },
  }
}

/** gsoc.track-all: daily fan-out of gsoc.track-user over everyone with targets. */
export function gsocTrackAllJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "gsoc.track-all",
    schema: z.object({}).passthrough() as unknown as z.ZodType<Record<string, never>>,
    concurrency: { limit: 1 },
    async handler(_p, ctx) {
      const rows = await c.db.selectDistinct({ userId: gsocTargets.userId }).from(gsocTargets)
      for (const r of rows) await ctx.enqueue("gsoc.track-user", { userId: r.userId }, { dedupeKey: `gsoc-track:${r.userId}` })
      ctx.log.info(`gsoc.track-all queued ${rows.length} users`)
    },
  }
}

/**
 * gsoc.map-orgs: weekly. Fills in the GitHub org for GSoC orgs that have none, from the
 * owner most of their project code links share (three or more), then relinks repos.
 * Admin-set mappings are never touched.
 */
export function gsocMapOrgsJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "gsoc.map-orgs",
    schema: z.object({}).passthrough() as unknown as z.ZodType<Record<string, never>>,
    concurrency: { limit: 1 },
    async handler(_p, ctx) {
      const unmapped = await c.db.select({ id: gsocOrgs.id, url: gsocOrgs.url }).from(gsocOrgs).where(and(isNull(gsocOrgs.githubOrg), or(isNull(gsocOrgs.githubOrgSource), eq(gsocOrgs.githubOrgSource, "auto"))))
      let mapped = 0
      for (const o of unmapped) {
        let owner = githubOrgFromUrls([o.url])
        if (!owner) {
          const links = await c.db.select({ codeUrl: gsocProjects.codeUrl }).from(gsocProjects).where(eq(gsocProjects.orgId, o.id))
          const counts = new Map<string, number>()
          for (const l of links) {
            const x = githubOrgFromUrls([l.codeUrl])?.toLowerCase()
            if (x) counts.set(x, (counts.get(x) ?? 0) + 1)
          }
          const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1])
          owner = best && best[1] >= 3 ? best[0] : null
        }
        if (owner) {
          await c.db.update(gsocOrgs).set({ githubOrg: owner, githubOrgSource: "auto", updatedAt: new Date() }).where(eq(gsocOrgs.id, o.id))
          mapped++
        }
      }
      const linked = await linkReposToGsoc(c)
      ctx.log.info(`gsoc.map-orgs mapped ${mapped} of ${unmapped.length} orgs; ${linked} repos linked`)
    },
  }
}
