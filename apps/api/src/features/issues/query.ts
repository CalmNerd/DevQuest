import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm"
import type { IssueFilters, RepoFilters } from "@devquest/contracts"
import { gsocOrgs, issues, repos } from "@devquest/db"
import type { Container } from "../../composition-root"

/**
 * Filter → SQL for issues and repos. Both pages answer from Postgres only; the indexes in
 * migration 0002 cover the default sorts and the common filters.
 */

const gsocOrgName = sql<string | null>`(select g.name from dq.gsoc_orgs g where g.github_org is not null and lower(g.github_org) = lower(${issues.repoOwner}) limit 1)`

export const issueColumns = {
  key: issues.key,
  repoFullName: issues.repoFullName,
  number: issues.number,
  title: issues.title,
  url: issues.url,
  labels: issues.labels,
  difficulty: issues.difficulty,
  author: issues.author,
  assignees: issues.assignees,
  comments: issues.comments,
  linkedPr: issues.linkedPr,
  isBounty: issues.isBounty,
  bountyAmountCents: issues.bountyAmountCents,
  bountyCurrency: issues.bountyCurrency,
  bountyConfidence: issues.bountyConfidence,
  issueCreatedAt: issues.issueCreatedAt,
  issueUpdatedAt: issues.issueUpdatedAt,
  repoStars: repos.stars,
  repoLanguage: repos.language,
  repoKnown: repos.id,
  gsocOrg: gsocOrgName,
}

type IssueRow = Record<string, any>

export function toIssueItem(r: IssueRow) {
  return {
    key: r.key,
    repoFullName: r.repoFullName,
    number: r.number,
    title: r.title,
    url: r.url,
    labels: r.labels,
    difficulty: r.difficulty,
    author: r.author,
    assignees: r.assignees,
    comments: r.comments,
    linkedPr: r.linkedPr,
    isBounty: r.isBounty,
    bounty: r.bountyAmountCents !== null ? { amountCents: r.bountyAmountCents, currency: r.bountyCurrency ?? "USD", confidence: r.bountyConfidence ?? 0 } : null,
    createdAt: r.issueCreatedAt ? new Date(r.issueCreatedAt).toISOString() : null,
    updatedAt: r.issueUpdatedAt ? new Date(r.issueUpdatedAt).toISOString() : null,
    repo: r.repoKnown !== null || r.gsocOrg ? { stars: r.repoStars ?? 0, language: r.repoLanguage ?? null, gsocOrg: r.gsocOrg ?? null } : null,
  }
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`)

export function issueWhere(f: Partial<IssueFilters>): SQL {
  const w: SQL[] = [sql`${issues.state} = 'open'`]
  if (f.q) w.push(sql`${issues.title} ilike ${`%${escapeLike(f.q)}%`}`)
  if (f.language) w.push(sql`lower(${repos.language}) = lower(${f.language})`)
  if (f.bounty === true) w.push(sql`${issues.isBounty}`)
  if (f.bounty === false) w.push(sql`not ${issues.isBounty}`)
  if (f.minAmount !== undefined) w.push(sql`${issues.bountyAmountCents} >= ${f.minAmount * 100}`)
  if (f.maxAmount !== undefined) w.push(sql`${issues.bountyAmountCents} <= ${f.maxAmount * 100}`)
  if (f.label) w.push(sql`${issues.labels} @> array[${f.label}]::text[]`)
  if (f.difficulty) w.push(sql`${issues.difficulty} = ${f.difficulty}`)
  if (f.minRepoStars !== undefined) w.push(sql`${repos.stars} >= ${f.minRepoStars}`)
  if (f.repoActiveDays !== undefined) w.push(sql`${repos.pushedAt} >= ${daysAgo(f.repoActiveDays)}`)
  if (f.unassigned) w.push(sql`${issues.assignees} = 0`)
  if (f.noLinkedPr) w.push(sql`not ${issues.linkedPr}`)
  if (f.maxComments !== undefined) w.push(sql`${issues.comments} <= ${f.maxComments}`)
  if (f.maxAgeDays !== undefined) w.push(sql`${issues.issueCreatedAt} >= ${daysAgo(f.maxAgeDays)}`)
  if (f.org) w.push(sql`lower(${issues.repoOwner}) = lower(${f.org})`)
  if (f.topic) w.push(sql`${repos.topics} @> array[${f.topic}]::text[]`)
  if (f.gsoc) {
    const slug = f.gsoc === "any" ? sql`true` : sql`g.slug = ${f.gsoc}`
    w.push(sql`exists (select 1 from dq.gsoc_orgs g where g.github_org is not null and lower(g.github_org) = lower(${issues.repoOwner}) and ${slug})`)
  }
  return and(...w)!
}

export function issueOrder(sort: IssueFilters["sort"]) {
  switch (sort) {
    case "amount":
      return [sql`${issues.bountyAmountCents} desc nulls last`, desc(issues.issueCreatedAt), asc(issues.key)]
    case "stars":
      return [sql`${repos.stars} desc nulls last`, desc(issues.issueCreatedAt), asc(issues.key)]
    case "active":
      return [sql`${issues.issueUpdatedAt} desc nulls last`, asc(issues.key)]
    default:
      return [sql`${issues.issueCreatedAt} desc nulls last`, asc(issues.key)]
  }
}

/** Count capped at 10,000 so a broad filter never scans the whole table just for a number. */
export const COUNT_CAP = 10_000

export async function searchIssues(c: Container, f: Partial<IssueFilters> & { sort: IssueFilters["sort"] }, offset: number, limit: number) {
  const where = issueWhere(f)
  const rows = await c.db
    .select(issueColumns)
    .from(issues)
    .leftJoin(repos, eq(repos.id, issues.repoId))
    .where(where)
    .orderBy(...issueOrder(f.sort))
    .offset(offset)
    .limit(limit + 1)
  const [{ n }] = (await c.db.execute(sql`select count(*)::int as n from (select 1 from dq.issues left join dq.repos on repos.id = issues.repo_id where ${where} limit ${COUNT_CAP}) t`)).rows as { n: number }[]
  return { rows: rows.slice(0, limit), more: rows.length > limit, total: n }
}

// ───────────────────────────── Repos ─────────────────────────────

export const repoColumns = {
  id: repos.id,
  fullName: repos.fullName,
  description: repos.description,
  language: repos.language,
  topics: repos.topics,
  license: repos.license,
  stars: repos.stars,
  forks: repos.forks,
  openIssues: repos.openIssues,
  goodFirstIssues: repos.goodFirstIssues,
  archived: repos.archived,
  homepage: repos.homepage,
  ownerAvatarUrl: repos.ownerAvatarUrl,
  pushedAt: repos.pushedAt,
  repoCreatedAt: repos.repoCreatedAt,
  gsocSlug: gsocOrgs.slug,
  gsocName: gsocOrgs.name,
}

export function toRepoItem(r: Record<string, any>) {
  return {
    id: Number(r.id),
    fullName: r.fullName,
    description: r.description,
    language: r.language,
    topics: r.topics,
    license: r.license,
    stars: r.stars,
    forks: r.forks,
    openIssues: r.openIssues,
    goodFirstIssues: r.goodFirstIssues,
    archived: r.archived,
    homepage: r.homepage,
    ownerAvatarUrl: r.ownerAvatarUrl,
    pushedAt: r.pushedAt ? new Date(r.pushedAt).toISOString() : null,
    createdAt: r.repoCreatedAt ? new Date(r.repoCreatedAt).toISOString() : null,
    gsocOrg: r.gsocSlug ? { slug: r.gsocSlug, name: r.gsocName } : null,
  }
}

export function repoWhere(f: Partial<RepoFilters>): SQL {
  const w: SQL[] = []
  if (f.archived !== true) w.push(sql`not ${repos.archived}`)
  if (f.q) w.push(sql`(${repos.fullName} ilike ${`%${escapeLike(f.q)}%`} or ${repos.description} ilike ${`%${escapeLike(f.q)}%`})`)
  if (f.language) w.push(sql`lower(${repos.language}) = lower(${f.language})`)
  if (f.topic) w.push(sql`${repos.topics} @> array[${f.topic}]::text[]`)
  if (f.license) w.push(sql`lower(${repos.license}) = lower(${f.license})`)
  if (f.minStars !== undefined) w.push(sql`${repos.stars} >= ${f.minStars}`)
  if (f.maxStars !== undefined) w.push(sql`${repos.stars} <= ${f.maxStars}`)
  if (f.minForks !== undefined) w.push(sql`${repos.forks} >= ${f.minForks}`)
  if (f.createdAfter) w.push(sql`${repos.repoCreatedAt} >= ${f.createdAfter}`)
  if (f.pushedAfter) w.push(sql`${repos.pushedAt} >= ${f.pushedAfter}`)
  if (f.hasGoodFirstIssues) w.push(sql`${repos.goodFirstIssues} > 0`)
  if (f.org) w.push(sql`lower(${repos.owner}) = lower(${f.org})`)
  if (f.gsoc) w.push(f.gsoc === "any" ? sql`${repos.gsocOrgId} is not null` : sql`${gsocOrgs.slug} = ${f.gsoc}`)
  return w.length ? and(...w)! : sql`true`
}

export function repoOrder(sort: RepoFilters["sort"]) {
  switch (sort) {
    case "forks":
      return [desc(repos.forks), asc(repos.id)]
    case "pushed":
      return [sql`${repos.pushedAt} desc nulls last`, asc(repos.id)]
    case "created":
      return [sql`${repos.repoCreatedAt} desc nulls last`, asc(repos.id)]
    default:
      return [desc(repos.stars), asc(repos.id)]
  }
}

export async function searchRepos(c: Container, f: Partial<RepoFilters> & { sort: RepoFilters["sort"] }, offset: number, limit: number) {
  const where = repoWhere(f)
  const rows = await c.db
    .select(repoColumns)
    .from(repos)
    .leftJoin(gsocOrgs, eq(gsocOrgs.id, repos.gsocOrgId))
    .where(where)
    .orderBy(...repoOrder(f.sort))
    .offset(offset)
    .limit(limit + 1)
  const [{ n }] = (await c.db.execute(sql`select count(*)::int as n from (select 1 from dq.repos left join dq.gsoc_orgs on gsoc_orgs.id = repos.gsoc_org_id where ${where} limit ${COUNT_CAP}) t`)).rows as { n: number }[]
  return { rows: rows.slice(0, limit), more: rows.length > limit, total: n }
}
