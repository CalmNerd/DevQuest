import { describe, expect, it } from "vitest"
import { GitHubIssueStateReader, GitHubLabelIssueSource, GitHubRepoSource, type GitHubRequest } from "../src"

const client = (request: GitHubRequest) => async () => ({ request })

describe("GitHubLabelIssueSource", () => {
  it("runs each label query, dedupes issues and keeps label and title hints", async () => {
    const queries: string[] = []
    const item = { id: 11, number: 3, title: "Fix login [$50 bounty]", html_url: "https://github.com/a/b/issues/3", repository_url: "https://api.github.com/repos/a/b", state: "open", labels: [{ name: "💎 Bounty" }], user: { login: "x" }, assignees: [], comments: 2, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-02T00:00:00Z" }
    const src = new GitHubLabelIssueSource(
      client(async (_route, params) => {
        queries.push(String(params?.q))
        return { data: { items: [item] } }
      }),
      ['label:"💎 Bounty"', "label:bounty"],
    )
    const out = await src.fetch({ limit: 10, since: new Date("2026-11-01T00:00:00Z") })
    expect(queries).toEqual(['label:"💎 Bounty" is:issue is:open archived:false updated:>=2026-11-01', "label:bounty is:issue is:open archived:false updated:>=2026-11-01"])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ repoFullName: "a/b", number: 3, labels: ["💎 Bounty"], comments: 2 })
    expect(out[0].hints?.map((h) => h.kind)).toEqual(["label", "title"])
  })
})

describe("GitHubRepoSource", () => {
  it("builds a star-band and date-window query", async () => {
    let q = ""
    const src = new GitHubRepoSource(
      client(async (_r, p) => {
        q = String(p?.q)
        return { data: { total_count: 1, items: [{ id: 1, full_name: "a/b", stargazers_count: 10, forks_count: 1, open_issues_count: 0, archived: false, created_at: "2020-01-01T00:00:00Z", license: { spdx_id: "MIT" }, topics: ["x"] }] } }
      }),
    )
    const res = await src.fetch({ minStars: 100, maxStars: 199, createdFrom: "2020-01-01", createdTo: "2020-12-31" }, 1)
    expect(q).toBe("stars:100..199 created:2020-01-01..2020-12-31 fork:false")
    expect(res.repos[0]).toMatchObject({ fullName: "a/b", license: "MIT", topics: ["x"] })
  })
})

describe("GitHubIssueStateReader", () => {
  it("batches issues into one GraphQL query and maps missing issues to null", async () => {
    const reader = new GitHubIssueStateReader(
      client(async (route, p) => {
        expect(route).toBe("POST /graphql")
        expect(String(p?.query)).toContain('i1: repository(owner: "a", name: "c")')
        return { data: { data: { i0: { issue: { databaseId: 5, title: "T", state: "CLOSED", updatedAt: "x", assignees: { totalCount: 1 }, comments: { totalCount: 0 }, labels: { nodes: [{ name: "bug" }] }, closedByPullRequestsReferences: { totalCount: 1 } } }, i1: null } } }
      }),
    )
    const out = await reader.read([
      { repoFullName: "a/b", number: 1 },
      { repoFullName: "a/c", number: 2 },
    ])
    expect(out.get("a/b#1")).toMatchObject({ state: "closed", linkedPr: true, assignees: 1, labels: ["bug"] })
    expect(out.get("a/c#2")).toBeNull()
  })
})
