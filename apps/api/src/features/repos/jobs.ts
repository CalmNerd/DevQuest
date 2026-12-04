import { z } from "zod"
import { sql } from "drizzle-orm"
import { splitDateWindow, STAR_BANDS } from "@devquest/core"
import { repoStarHistory, repos } from "@devquest/db"
import type { CrawlWindow, JobDefinition, SourcedRepo } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { withHealth } from "../health"
import { linkReposToGsoc } from "../gsoc/import"
import { recountGoodFirstIssues } from "../issues/jobs"

const today = () => new Date().toISOString().slice(0, 10)
const CRAWL_START = "2008-01-01"
const SEARCH_CAP = 1000

/** Upserts crawled repos and records today's star count for each. */
export async function upsertRepos(c: Container, items: SourcedRepo[]) {
  if (!items.length) return
  const now = new Date()
  await c.db
    .insert(repos)
    .values(
      items.map((r) => {
        const [owner, name] = r.fullName.split("/")
        return {
          id: r.githubId,
          fullName: r.fullName,
          owner,
          name,
          description: r.description?.slice(0, 1000) ?? null,
          language: r.language,
          topics: r.topics.slice(0, 30),
          license: r.license,
          stars: r.stars,
          forks: r.forks,
          openIssues: r.openIssues,
          archived: r.archived,
          homepage: r.homepage,
          ownerAvatarUrl: r.ownerAvatarUrl,
          repoCreatedAt: new Date(r.createdAt),
          pushedAt: r.pushedAt ? new Date(r.pushedAt) : null,
          crawledAt: now,
        }
      }),
    )
    .onConflictDoUpdate({
      target: repos.id,
      set: {
        fullName: sql`excluded.full_name`,
        owner: sql`excluded.owner`,
        name: sql`excluded.name`,
        description: sql`excluded.description`,
        language: sql`excluded.language`,
        topics: sql`excluded.topics`,
        license: sql`excluded.license`,
        stars: sql`excluded.stars`,
        forks: sql`excluded.forks`,
        openIssues: sql`excluded.open_issues`,
        archived: sql`excluded.archived`,
        homepage: sql`excluded.homepage`,
        ownerAvatarUrl: sql`excluded.owner_avatar_url`,
        pushedAt: sql`excluded.pushed_at`,
        crawledAt: now,
        updatedAt: now,
      },
    })
  const date = today()
  await c.db
    .insert(repoStarHistory)
    .values(items.map((r) => ({ repoId: r.githubId, date, stars: r.stars })))
    .onConflictDoUpdate({ target: [repoStarHistory.repoId, repoStarHistory.date], set: { stars: sql`excluded.stars` } })
}

/** Points stored issues at their repo row once the repo is known. */
export async function linkIssuesToRepos(c: Container) {
  await c.db.execute(sql`
    update dq.issues i set repo_id = r.id
    from dq.repos r
    where i.repo_id is null and lower(r.full_name) = lower(i.repo_full_name)
  `)
}

const crawlPayload = z.object({ band: z.number().int().min(0).optional(), maxRequests: z.number().int().min(1).max(500).optional() })

/**
 * repos.crawl: walks GitHub search by star band and creation-date window, splitting any
 * window over the 1,000-result cap, so the local table gets past search's limit. With no
 * band it fans out one job per band.
 */
export function reposCrawlJob(c: Container): JobDefinition<z.infer<typeof crawlPayload>> {
  return {
    name: "repos.crawl",
    schema: crawlPayload,
    concurrency: { limit: 1 },
    retry: { attempts: 3, backoff: "exponential", delayMs: 60_000 },
    async handler({ band, maxRequests = 120 }, ctx) {
      if (band === undefined) {
        for (let i = 0; i < STAR_BANDS.length; i++) await ctx.enqueue("repos.crawl", { band: i, maxRequests }, { dedupeKey: `repos.crawl:${i}` })
        return
      }
      const [minStars, maxStars] = STAR_BANDS[band] ?? STAR_BANDS[0]
      const stack: CrawlWindow[] = [{ minStars, maxStars, createdFrom: CRAWL_START, createdTo: today() }]
      let requests = 0
      let stored = 0
      await withHealth(c, c.discovery.repoSource.name, async () => {
        while (stack.length && requests < maxRequests) {
          const w = stack.pop()!
          const first = await c.discovery.repoSource.fetch(w, 1)
          requests++
          const halves = first.total > SEARCH_CAP ? splitDateWindow(w.createdFrom, w.createdTo) : null
          if (halves) {
            for (const [from, to] of halves) stack.push({ ...w, createdFrom: from, createdTo: to })
            continue
          }
          await upsertRepos(c, first.repos)
          stored += first.repos.length
          const pages = Math.min(10, Math.ceil(Math.min(first.total, SEARCH_CAP) / 100))
          for (let page = 2; page <= pages && requests < maxRequests; page++) {
            const next = await c.discovery.repoSource.fetch(w, page)
            requests++
            await upsertRepos(c, next.repos)
            stored += next.repos.length
            if (next.repos.length < 100) break
          }
        }
      })
      await linkReposToGsoc(c)
      await linkIssuesToRepos(c)
      await recountGoodFirstIssues(c)
      ctx.log.info(`repos.crawl band ${band}: ${stored} repos in ${requests} requests${stack.length ? `, ${stack.length} windows left for next run` : ""}`)
    },
  }
}

const historyPayload = z.object({ limit: z.number().int().min(1).max(20_000).optional() })

/**
 * repos.star-history: daily. Refreshes star counts of tracked repos (the most starred plus
 * every GSoC-linked repo) and writes today's row, which trending reads.
 */
export function reposStarHistoryJob(c: Container): JobDefinition<z.infer<typeof historyPayload>> {
  return {
    name: "repos.star-history",
    schema: historyPayload,
    concurrency: { limit: 1 },
    async handler({ limit = 5000 }, ctx) {
      const tracked = (await c.db.execute(sql`
        (select full_name, id from dq.repos where not archived order by stars desc limit ${limit})
        union
        (select full_name, id from dq.repos where gsoc_org_id is not null and not archived)
      `)).rows as { full_name: string; id: string }[]
      const date = today()
      let updated = 0
      await withHealth(c, "repos:star-history", async () => {
        for (let i = 0; i < tracked.length; i += 500) {
          const chunk = tracked.slice(i, i + 500)
          const stats = await c.discovery.repoStats.read(chunk.map((r) => r.full_name))
          for (const r of chunk) {
            const s = stats.get(r.full_name.toLowerCase())
            if (!s) continue
            const id = Number(r.id)
            await c.db.update(repos).set({ stars: s.stars, forks: s.forks, archived: s.archived, pushedAt: s.pushedAt ? new Date(s.pushedAt) : null, updatedAt: new Date() }).where(sql`${repos.id} = ${id}`)
            await c.db.insert(repoStarHistory).values({ repoId: id, date, stars: s.stars }).onConflictDoUpdate({ target: [repoStarHistory.repoId, repoStarHistory.date], set: { stars: s.stars } })
            updated++
          }
        }
      })
      ctx.log.info(`repos.star-history: ${updated} of ${tracked.length} repos`)
    },
  }
}
