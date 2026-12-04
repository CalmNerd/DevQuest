/**
 * Discovery ports (phase 3). Each issue or repo source is one adapter; the ingestion jobs
 * only see these shapes, so adding a bounty platform is a new adapter, not a new job.
 */

export interface BountyHint {
  /** Free text the bounty parser reads: a label, a title or a bot comment. */
  text: string
  kind: "label" | "title" | "comment" | "platform"
}

export interface SourcedIssue {
  githubId: number | null
  repoFullName: string
  number: number
  title: string | null
  url: string
  state: "open" | "closed"
  labels: string[]
  author: string | null
  assignees: number
  comments: number
  linkedPr: boolean
  createdAt: string | null
  updatedAt: string | null
  /** A platform that states the bounty exactly (Algora) sets it; GitHub sources leave hints. */
  bounty?: { amountCents: number; currency: string; confidence: number } | null
  hints?: BountyHint[]
}

export interface IssueSource {
  /** Stable id, also the source_health key, e.g. "issues:github-labels". */
  readonly name: string
  fetch(opts: { limit: number; since?: Date }): Promise<SourcedIssue[]>
}

export interface SourcedRepo {
  githubId: number
  fullName: string
  description: string | null
  language: string | null
  topics: string[]
  license: string | null
  stars: number
  forks: number
  openIssues: number
  archived: boolean
  createdAt: string
  pushedAt: string | null
  homepage: string | null
  ownerAvatarUrl: string | null
}

/** One crawl window: a star band and a creation-date range, each kept under the 1,000-result cap. */
export interface CrawlWindow {
  minStars: number
  maxStars: number | null
  createdFrom: string
  createdTo: string
}

export interface RepoSource {
  readonly name: string
  /** Returns one page of a window and the window's total count (so the crawler can split it). */
  fetch(window: CrawlWindow, page: number): Promise<{ repos: SourcedRepo[]; total: number }>
}

/** State re-check for issues already stored (closed, assigned, PR linked). */
export interface IssueStateReader {
  read(issues: { repoFullName: string; number: number }[]): Promise<Map<string, Pick<SourcedIssue, "state" | "assignees" | "comments" | "linkedPr" | "title" | "labels" | "updatedAt" | "githubId"> | null>>
}

/** Current numbers for tracked repos (daily star history). */
export interface RepoStatsReader {
  read(fullNames: string[]): Promise<Map<string, { stars: number; forks: number; archived: boolean; pushedAt: string | null } | null>>
}
