import type { IssueSource, SourcedIssue } from "@devquest/ports"

/**
 * Algora bounties through its public org endpoint:
 * GET https://console.algora.io/api/orgs/{org}/bounties?limit&cursor
 * Rewards are in cents. The response has no title, so the issues state job fills it in
 * from GitHub on its next pass.
 */
export interface AlgoraOptions {
  orgs: string[]
  fetch?: typeof fetch
  baseUrl?: string
  maxPagesPerOrg?: number
}

export class AlgoraIssueSource implements IssueSource {
  readonly name = "issues:algora"
  constructor(private readonly opts: AlgoraOptions) {}

  async fetch(opts: { limit: number }): Promise<SourcedIssue[]> {
    const f = this.opts.fetch ?? fetch
    const base = this.opts.baseUrl ?? "https://console.algora.io/api"
    const out: SourcedIssue[] = []
    for (const org of this.opts.orgs) {
      let cursor: string | undefined
      for (let page = 0; page < (this.opts.maxPagesPerOrg ?? 5) && out.length < opts.limit; page++) {
        const url = new URL(`${base}/orgs/${encodeURIComponent(org)}/bounties`)
        url.searchParams.set("limit", "100")
        if (cursor) url.searchParams.set("cursor", cursor)
        const res = await f(url, { headers: { accept: "application/json" } })
        if (!res.ok) throw new Error(`Algora ${org}: HTTP ${res.status}`)
        const body = (await res.json()) as { items?: any[]; next_cursor?: string | null }
        for (const b of body.items ?? []) {
          if (b.status !== "active" || b.task?.forge !== "github" || !b.task?.repo_owner || !b.task?.repo_name || !b.task?.number) continue
          const amount = b.reward?.amount ?? b.amount
          const currency = b.reward?.currency ?? b.currency ?? "USD"
          const repoFullName = `${b.task.repo_owner}/${b.task.repo_name}`
          out.push({
            githubId: null,
            repoFullName,
            number: Number(b.task.number),
            title: null,
            url: `https://github.com/${repoFullName}/issues/${b.task.number}`,
            state: "open",
            labels: [],
            author: null,
            assignees: 0,
            comments: 0,
            linkedPr: false,
            createdAt: b.created_at ?? null,
            updatedAt: b.updated_at ?? null,
            bounty: typeof amount === "number" && amount > 0 ? { amountCents: Math.round(amount), currency: String(currency).toUpperCase(), confidence: 1 } : null,
          })
        }
        cursor = body.next_cursor ?? undefined
        if (!cursor || !(body.items ?? []).length) break
      }
    }
    return out.slice(0, opts.limit)
  }
}
