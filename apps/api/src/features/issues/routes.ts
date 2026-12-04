import type { Hono } from "hono"
import { and, desc, eq } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { difficultyFromLabels } from "@devquest/core"
import { savedFilters } from "@devquest/db"
import type { Container } from "../../composition-root"
import { ApiError, notFound } from "../../http/errors"
import { decodeCursor, encodeCursor } from "../../http/cursor"
import { mount, type AppEnv } from "../../http/router"
import { bountyOf } from "./jobs"
import { searchIssues, toIssueItem } from "./query"

const MAX_SAVED_FILTERS = 20

const toSaved = (f: typeof savedFilters.$inferSelect) => ({ id: f.id, name: f.name, query: f.query, alert: f.alert, newMatches: f.newMatches, createdAt: f.createdAt.toISOString() })

export function issueRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.issues, async ({ ctx, query }) => {
    const { cursor, limit, ...filters } = query
    const offset = decodeCursor(cursor)
    const { rows, more, total } = await searchIssues(c, filters, offset, limit)
    ctx.header("Cache-Control", "public, s-maxage=120, stale-while-revalidate=600")
    return { items: rows.map(toIssueItem), nextCursor: more ? encodeCursor(offset + limit) : null, total }
  })

  /**
   * Long-tail fallback: queries the local tables can't answer go to GitHub search with the
   * signed-in user's own token (their 30 searches a minute), cached for 10 minutes.
   */
  mount(app, c, routes.issuesLive, async ({ user, query }) => {
    const cacheKey = `issues-live:${query.page}:${query.q.toLowerCase()}`
    const hit = await c.cache.get<{ items: unknown[]; total: number }>(cacheKey)
    if (hit) return { ...(hit as { items: any[]; total: number }), cached: true }
    const gh = await c.broker.githubFor({ kind: "user", userId: user.id })
    const { data } = await gh.request("GET /search/issues", { q: `${query.q} is:issue is:open`, per_page: 25, page: query.page })
    const items = (data.items ?? []).map((it: any) => {
      const repoFullName = String(it.repository_url).split("/").slice(-2).join("/")
      const labels: string[] = (it.labels ?? []).map((l: any) => (typeof l === "string" ? l : l.name)).filter(Boolean)
      const { parsed, isBounty } = bountyOf({ labels, title: it.title, bounty: null })
      return {
        key: `${repoFullName.toLowerCase()}#${it.number}`,
        repoFullName,
        number: it.number,
        title: it.title,
        url: it.html_url,
        labels,
        difficulty: difficultyFromLabels(labels),
        author: it.user?.login ?? null,
        assignees: it.assignees?.length ?? 0,
        comments: it.comments ?? 0,
        linkedPr: false,
        isBounty,
        bounty: parsed,
        createdAt: it.created_at ?? null,
        updatedAt: it.updated_at ?? null,
        repo: null,
      }
    })
    const out = { items, total: Math.min(data.total_count ?? 0, 1000) }
    await c.cache.set(cacheKey, out, { ttlSeconds: 600 })
    return { ...out, cached: false }
  })

  mount(app, c, routes.savedFilters, async ({ user }) => {
    const rows = await c.db.select().from(savedFilters).where(eq(savedFilters.userId, user.id)).orderBy(desc(savedFilters.createdAt))
    return { items: rows.map(toSaved) }
  })

  mount(app, c, routes.createSavedFilter, async ({ user, body }) => {
    const existing = await c.db.select({ id: savedFilters.id }).from(savedFilters).where(eq(savedFilters.userId, user.id))
    if (existing.length >= MAX_SAVED_FILTERS) throw new ApiError(400, "bad_request", `You can save up to ${MAX_SAVED_FILTERS} filters`)
    const [row] = await c.db.insert(savedFilters).values({ userId: user.id, name: body.name, query: body.query as Record<string, unknown>, alert: body.alert }).returning()
    return { item: toSaved(row) }
  })

  mount(app, c, routes.deleteSavedFilter, async ({ user, params }) => {
    const deleted = await c.db.delete(savedFilters).where(and(eq(savedFilters.id, params.id), eq(savedFilters.userId, user.id))).returning({ id: savedFilters.id })
    if (!deleted.length) throw notFound()
    return { ok: true as const }
  })

  mount(app, c, routes.seenSavedFilter, async ({ user, params }) => {
    const updated = await c.db
      .update(savedFilters)
      .set({ newMatches: 0, lastCheckedAt: new Date() })
      .where(and(eq(savedFilters.id, params.id), eq(savedFilters.userId, user.id)))
      .returning({ id: savedFilters.id })
    if (!updated.length) throw notFound()
    return { ok: true as const }
  })
}
