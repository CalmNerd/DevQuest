import { z } from "zod"
import { defineRoute } from "./http"

/**
 * Live GitHub search, as the old repositories and Hunt Issues pages used it. The API runs the
 * search with the viewer's own token when signed in (or the shared public token otherwise),
 * caches each result for a few minutes and returns GitHub's response as it is.
 */
const searchQuery = z.object({
  q: z.string().min(1).max(256),
  sort: z.string().max(20).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).max(10).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(10),
})

const searchResponse = z.object({ total_count: z.number(), incomplete_results: z.boolean(), items: z.array(z.record(z.unknown())) })

export const githubProxyRoutes = {
  githubSearchRepos: defineRoute({ method: "GET", path: "/github/search/repositories", access: "public", feature: "repos", query: searchQuery, response: searchResponse }),
  githubSearchIssues: defineRoute({ method: "GET", path: "/github/search/issues", access: "public", feature: "issues", query: searchQuery, response: searchResponse }),
  githubRepo: defineRoute({
    method: "GET",
    path: "/github/repos/:owner/:repo",
    access: "public",
    feature: "repos",
    params: z.object({ owner: z.string().regex(/^[\w.-]{1,100}$/), repo: z.string().regex(/^[\w.-]{1,100}$/) }),
    response: z.record(z.unknown()),
  }),
} as const
