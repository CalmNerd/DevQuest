import type { CrawlWindow, IssueSource, IssueStateReader, RepoSource, RepoStatsReader, SourcedIssue, SourcedRepo } from "@devquest/ports"

/**
 * GitHub adapters for discovery. They take a `client()` that returns something with
 * Octokit's `request` shape, so the API passes the token broker's app-installation client and
 * tests pass a fake. Search is 30 requests a minute, so callers keep page counts small.
 */
export type GitHubRequest = (route: string, params?: Record<string, unknown>) => Promise<{ data: any }>
export type ClientFactory = () => Promise<{ request: GitHubRequest }>

/** Label searches that find bounties and beginner issues. Each is one GitHub search query. */
export const DEFAULT_ISSUE_QUERIES = [
  'label:"💎 Bounty"',
  "label:bounty",
  'label:"bounty 💰"',
  "label:reward",
  'label:"good first issue" no:assignee',
  'label:"help wanted" no:assignee',
]

const labelNames = (labels: unknown[]): string[] =>
  labels.map((l) => (typeof l === "string" ? l : (l as { name?: string })?.name)).filter((x): x is string => !!x)

function repoFromUrl(repositoryUrl: string): string {
  return repositoryUrl.split("/").slice(-2).join("/")
}

export class GitHubLabelIssueSource implements IssueSource {
  readonly name = "issues:github-labels"
  constructor(
    private readonly client: ClientFactory,
    private readonly queries: string[] = DEFAULT_ISSUE_QUERIES,
    private readonly maxPagesPerQuery = 2,
  ) {}

  async fetch(opts: { limit: number; since?: Date }): Promise<SourcedIssue[]> {
    const gh = await this.client()
    const out = new Map<string, SourcedIssue>()
    const since = opts.since ? ` updated:>=${opts.since.toISOString().slice(0, 10)}` : ""
    for (const q of this.queries) {
      for (let page = 1; page <= this.maxPagesPerQuery && out.size < opts.limit; page++) {
        const { data } = await gh.request("GET /search/issues", { q: `${q} is:issue is:open archived:false${since}`, sort: "updated", order: "desc", per_page: 100, page })
        for (const item of data.items ?? []) {
          const repoFullName = repoFromUrl(item.repository_url)
          const labels = labelNames(item.labels ?? [])
          out.set(`${repoFullName.toLowerCase()}#${item.number}`, {
            githubId: item.id,
            repoFullName,
            number: item.number,
            title: item.title,
            url: item.html_url,
            state: item.state === "closed" ? "closed" : "open",
            labels,
            author: item.user?.login ?? null,
            assignees: item.assignees?.length ?? (item.assignee ? 1 : 0),
            comments: item.comments ?? 0,
            linkedPr: false,
            createdAt: item.created_at ?? null,
            updatedAt: item.updated_at ?? null,
            hints: [...labels.map((text) => ({ text, kind: "label" as const })), { text: item.title, kind: "title" as const }],
          })
        }
        if ((data.items ?? []).length < 100) break
      }
    }
    return [...out.values()].slice(0, opts.limit)
  }
}

export class GitHubRepoSource implements RepoSource {
  readonly name = "repos:github-search"
  constructor(private readonly client: ClientFactory) {}

  async fetch(w: CrawlWindow, page: number): Promise<{ repos: SourcedRepo[]; total: number }> {
    const gh = await this.client()
    const stars = w.maxStars === null ? `>=${w.minStars}` : `${w.minStars}..${w.maxStars}`
    const { data } = await gh.request("GET /search/repositories", {
      q: `stars:${stars} created:${w.createdFrom}..${w.createdTo} fork:false`,
      sort: "stars",
      order: "desc",
      per_page: 100,
      page,
    })
    return {
      total: data.total_count ?? 0,
      repos: (data.items ?? []).map(
        (r: any): SourcedRepo => ({
          githubId: r.id,
          fullName: r.full_name,
          description: r.description ?? null,
          language: r.language ?? null,
          topics: r.topics ?? [],
          license: r.license?.spdx_id && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : null,
          stars: r.stargazers_count ?? 0,
          forks: r.forks_count ?? 0,
          openIssues: r.open_issues_count ?? 0,
          archived: !!r.archived,
          createdAt: r.created_at,
          pushedAt: r.pushed_at ?? null,
          homepage: r.homepage || null,
          ownerAvatarUrl: r.owner?.avatar_url ?? null,
        }),
      ),
    }
  }
}

const ISSUE_FIELDS = `databaseId title state updatedAt assignees { totalCount } comments { totalCount } labels(first: 30) { nodes { name } } closedByPullRequestsReferences(first: 1, includeClosedPrs: false) { totalCount }`

/** Re-reads stored issues in batches of 25 with one GraphQL call per batch. */
export class GitHubIssueStateReader implements IssueStateReader {
  constructor(private readonly client: ClientFactory) {}

  async read(items: { repoFullName: string; number: number }[]) {
    const gh = await this.client()
    const result = new Map<string, any>()
    for (let i = 0; i < items.length; i += 25) {
      const batch = items.slice(i, i + 25)
      const parts = batch.map((it, j) => {
        const [owner, name] = it.repoFullName.split("/")
        return `i${j}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { issue(number: ${Number(it.number)}) { ${ISSUE_FIELDS} } }`
      })
      const { data } = await gh.request("POST /graphql", { query: `query { ${parts.join("\n")} }` })
      const payload = data?.data ?? {}
      batch.forEach((it, j) => {
        const issue = payload[`i${j}`]?.issue
        const key = `${it.repoFullName.toLowerCase()}#${it.number}`
        result.set(
          key,
          issue
            ? {
                githubId: issue.databaseId ?? null,
                title: issue.title,
                state: issue.state === "OPEN" ? "open" : "closed",
                updatedAt: issue.updatedAt,
                assignees: issue.assignees?.totalCount ?? 0,
                comments: issue.comments?.totalCount ?? 0,
                labels: (issue.labels?.nodes ?? []).map((n: { name: string }) => n.name),
                linkedPr: (issue.closedByPullRequestsReferences?.totalCount ?? 0) > 0,
              }
            : null,
        )
      })
    }
    return result
  }
}

/** Star, fork and push numbers for up to 50 repos per GraphQL call. */
export class GitHubRepoStatsReader implements RepoStatsReader {
  constructor(private readonly client: ClientFactory) {}

  async read(fullNames: string[]) {
    const gh = await this.client()
    const out = new Map<string, { stars: number; forks: number; archived: boolean; pushedAt: string | null } | null>()
    for (let i = 0; i < fullNames.length; i += 50) {
      const batch = fullNames.slice(i, i + 50)
      const parts = batch.map((full, j) => {
        const [owner, name] = full.split("/")
        return `r${j}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { stargazerCount forkCount isArchived pushedAt }`
      })
      const { data } = await gh.request("POST /graphql", { query: `query { ${parts.join("\n")} }` })
      const payload = data?.data ?? {}
      batch.forEach((full, j) => {
        const r = payload[`r${j}`]
        out.set(full.toLowerCase(), r ? { stars: r.stargazerCount, forks: r.forkCount, archived: !!r.isArchived, pushedAt: r.pushedAt ?? null } : null)
      })
    }
    return out
  }
}
