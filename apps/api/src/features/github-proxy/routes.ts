import crypto from "node:crypto"
import type { Hono } from "hono"
import { routes } from "@devquest/contracts"
import type { User } from "@devquest/db"
import { NeedsReauthError, NoTokenError, type GitHubClient } from "@devquest/github"
import type { Container } from "../../composition-root"
import { ApiError, notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { requester, type Requester } from "../profile/lookup"

/** Signed-out searches that miss the cache, per IP. GitHub allows 30 searches a minute per token. */
export const SEARCH_LIMITS = { anonymous: 30, windowSeconds: 600 }
const TTL = { repositories: 600, issues: 300, repo: 900 }

/** Rate-limit key for a signed-out searcher; the IP is stored only as an HMAC. */
export const searchLimitKey = (c: Container, ip: string | undefined) => `search:ip:${crypto.createHmac("sha256", c.env.SESSION_SECRET).update(ip ?? "unknown").digest("hex").slice(0, 32)}`

const hash = (v: unknown) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32)

/**
 * Live GitHub search for the repositories and Hunt Issues pages, as the old app did it: the
 * viewer's own token when signed in, the shared public token otherwise. Results are cached
 * for everyone, so the shared token is only spent on a search nobody ran recently.
 */
export function githubProxyRoutes(app: Hono<AppEnv>, c: Container) {
  async function client(user: User | null): Promise<GitHubClient> {
    try {
      if (user) return await c.broker.githubFor({ kind: "user", userId: user.id })
    } catch (error) {
      if (!(error instanceof NeedsReauthError)) throw error
    }
    try {
      return await c.broker.githubFor({ kind: "app-public" })
    } catch (error) {
      if (error instanceof NoTokenError) throw new ApiError(503, "internal", "GitHub search isn't set up on this server yet (GITHUB_TOKEN). Sign in to search with your own account.")
      throw error
    }
  }

  async function limited(who: Requester) {
    if (who.user) return
    const rl = await c.rateLimiter.consume(searchLimitKey(c, who.ip), SEARCH_LIMITS.anonymous, SEARCH_LIMITS.windowSeconds)
    if (!rl.allowed) throw new ApiError(429, "rate_limited", `Too many searches. Sign in to search more, or try again in ${Math.max(1, Math.ceil(rl.resetSeconds / 60))} min.`)
  }

  async function cached<T>(key: string, ttlSeconds: number, who: Requester, run: (gh: GitHubClient) => Promise<T>): Promise<T> {
    const hit = await c.cache.get<T>(key)
    if (hit) return hit
    await limited(who)
    const gh = await client(who.user)
    let value: T
    try {
      value = await run(gh)
    } catch (error) {
      const status = (error as { status?: number }).status
      if (status === 404) throw notFound("Not found on GitHub")
      if (status === 401) throw new ApiError(503, "internal", "GitHub rejected the server's token (GITHUB_TOKEN). Sign in to search with your own account.")
      if (status === 422) throw new ApiError(400, "bad_request", "GitHub couldn't run that search. Try fewer or simpler filters.")
      if (status === 403 || status === 429) throw new ApiError(429, "rate_limited", "GitHub's search limit was reached. Try again in a minute.")
      throw error
    }
    await c.cache.set(key, value, { ttlSeconds })
    return value
  }

  const search = (kind: "repositories" | "issues") =>
    async ({ ctx, user, query }: { ctx: Parameters<Parameters<typeof mount>[3]>[0]["ctx"]; user: User | null; query: { q: string; sort?: string; order?: "asc" | "desc"; page: number; per_page: number } }) => {
      const params = { q: query.q, sort: query.sort, order: query.order, page: query.page, per_page: query.per_page }
      const data = await cached(`gh:search:${kind}:${hash(params)}`, TTL[kind], requester(ctx, user), async (gh) => {
        const res = await gh.request(`GET /search/${kind}`, params as never)
        const body = res.data as { total_count: number; incomplete_results: boolean; items: Record<string, unknown>[] }
        return { total_count: body.total_count, incomplete_results: body.incomplete_results, items: body.items }
      })
      ctx.header("Cache-Control", `public, s-maxage=${TTL[kind]}, stale-while-revalidate=${TTL[kind] * 4}`)
      return data
    }

  mount(app, c, routes.githubSearchRepos, search("repositories"))
  mount(app, c, routes.githubSearchIssues, search("issues"))

  mount(app, c, routes.githubRepo, async ({ ctx, user, params }) => {
    const data = await cached(`gh:repo:${params.owner.toLowerCase()}/${params.repo.toLowerCase()}`, TTL.repo, requester(ctx, user), async (gh) => {
      const res = await gh.request("GET /repos/{owner}/{repo}", { owner: params.owner, repo: params.repo })
      // The issue list shows a repo's language mix, as before.
      const languages = await gh
        .request("GET /repos/{owner}/{repo}/languages", { owner: params.owner, repo: params.repo })
        .then((r) => r.data)
        .catch(() => ({}))
      return { ...(res.data as unknown as Record<string, unknown>), languages }
    })
    ctx.header("Cache-Control", `public, s-maxage=${TTL.repo}`)
    return data
  })
}
