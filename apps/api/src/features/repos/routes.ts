import type { Hono } from "hono"
import { sql } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import type { Container } from "../../composition-root"
import { decodeCursor, encodeCursor } from "../../http/cursor"
import { mount, type AppEnv } from "../../http/router"
import { searchRepos, toRepoItem } from "../issues/query"

export function repoRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.repos, async ({ ctx, query }) => {
    const { cursor, limit, ...filters } = query
    const offset = decodeCursor(cursor)
    const { rows, more, total } = await searchRepos(c, filters, offset, limit)
    ctx.header("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600")
    return { items: rows.map(toRepoItem), nextCursor: more ? encodeCursor(offset + limit) : null, total }
  })

  // Trending = star growth between the latest snapshot day and N days before it.
  mount(app, c, routes.reposTrending, async ({ ctx, query }) => {
    const days = Number(query.window)
    const lang = query.language ? sql`and lower(r.language) = lower(${query.language})` : sql``
    const rows = (await c.db.execute(sql`
      with latest as (select max(date) as d from dq.repo_star_history)
      select r.id, r.full_name as "fullName", r.description, r.language, r.topics, r.license, r.stars, r.forks,
             r.open_issues as "openIssues", r.good_first_issues as "goodFirstIssues", r.archived, r.homepage,
             r.owner_avatar_url as "ownerAvatarUrl", r.pushed_at as "pushedAt", r.repo_created_at as "repoCreatedAt",
             g.slug as "gsocSlug", g.name as "gsocName",
             (now.stars - before.stars)::int as "starsGained", (select d from latest)::text as "asOf"
      from latest
      join dq.repo_star_history now on now.date = latest.d
      join dq.repo_star_history before on before.repo_id = now.repo_id and before.date = latest.d - ${days}::int
      join dq.repos r on r.id = now.repo_id
      left join dq.gsoc_orgs g on g.id = r.gsoc_org_id
      where not r.archived and now.stars > before.stars ${lang}
      order by "starsGained" desc, r.id
      limit ${query.limit}
    `)).rows as Record<string, any>[]
    ctx.header("Cache-Control", "public, s-maxage=900, stale-while-revalidate=3600")
    return { items: rows.map((r) => ({ ...toRepoItem(r), starsGained: r.starsGained })), window: days, asOf: rows[0]?.asOf ?? null }
  })
}
