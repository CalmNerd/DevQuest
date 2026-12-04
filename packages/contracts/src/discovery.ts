import { z } from "zod"
import { defineRoute, page } from "./http"

/** "true"/"false" in query strings, real booleans in saved-filter bodies. */
const bool = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")])
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const shortText = z.string().trim().min(1).max(80)

// ───────────────────────────── Issues ─────────────────────────────

/** Issue filters. Query-string friendly; the same object is stored in saved filters. */
export const issueFilters = z.object({
  q: shortText.optional(),
  language: shortText.optional(),
  bounty: bool.optional(),
  minAmount: z.coerce.number().int().min(0).max(1_000_000).optional(),
  maxAmount: z.coerce.number().int().min(0).max(1_000_000).optional(),
  label: shortText.optional(),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  minRepoStars: z.coerce.number().int().min(0).optional(),
  /** Repo pushed within this many days. */
  repoActiveDays: z.coerce.number().int().min(1).max(3650).optional(),
  unassigned: bool.optional(),
  noLinkedPr: bool.optional(),
  maxComments: z.coerce.number().int().min(0).max(10_000).optional(),
  /** Opened within this many days. */
  maxAgeDays: z.coerce.number().int().min(1).max(3650).optional(),
  /** "any" for every GSoC org, or one org's slug. */
  gsoc: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
  org: z.string().regex(/^[A-Za-z0-9-]{1,39}$/).optional(),
  topic: z.string().regex(/^[a-z0-9-]{1,50}$/).optional(),
  sort: z.enum(["newest", "amount", "stars", "active"]).default("newest"),
})
export type IssueFilters = z.infer<typeof issueFilters>

export const issueItem = z.object({
  key: z.string(),
  repoFullName: z.string(),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  labels: z.array(z.string()),
  difficulty: z.string().nullable(),
  author: z.string().nullable(),
  assignees: z.number(),
  comments: z.number(),
  linkedPr: z.boolean(),
  bounty: z.object({ amountCents: z.number(), currency: z.string(), confidence: z.number() }).nullable(),
  isBounty: z.boolean(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  repo: z.object({ stars: z.number(), language: z.string().nullable(), gsocOrg: z.string().nullable() }).nullable(),
})

export const savedFilter = z.object({
  id: z.string(),
  name: z.string(),
  query: z.record(z.unknown()),
  alert: z.enum(["none", "weekly"]),
  newMatches: z.number(),
  createdAt: z.string(),
})

// ───────────────────────────── Repos ─────────────────────────────

export const repoFilters = z.object({
  q: shortText.optional(),
  language: shortText.optional(),
  topic: z.string().regex(/^[a-z0-9-]{1,50}$/).optional(),
  license: z.string().regex(/^[A-Za-z0-9.+-]{1,40}$/).optional(),
  minStars: z.coerce.number().int().min(0).optional(),
  maxStars: z.coerce.number().int().min(0).optional(),
  minForks: z.coerce.number().int().min(0).optional(),
  createdAfter: day.optional(),
  pushedAfter: day.optional(),
  hasGoodFirstIssues: bool.optional(),
  archived: bool.optional(),
  org: z.string().regex(/^[A-Za-z0-9-]{1,39}$/).optional(),
  gsoc: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
  sort: z.enum(["stars", "forks", "pushed", "created"]).default("stars"),
})
export type RepoFilters = z.infer<typeof repoFilters>

export const repoItem = z.object({
  id: z.number(),
  fullName: z.string(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  topics: z.array(z.string()),
  license: z.string().nullable(),
  stars: z.number(),
  forks: z.number(),
  openIssues: z.number(),
  goodFirstIssues: z.number(),
  archived: z.boolean(),
  homepage: z.string().nullable(),
  ownerAvatarUrl: z.string().nullable(),
  pushedAt: z.string().nullable(),
  createdAt: z.string().nullable(),
  gsocOrg: z.object({ slug: z.string(), name: z.string() }).nullable(),
})

// ───────────────────────────── GSoC ─────────────────────────────

export const gsocProject = z.object({
  title: z.string(),
  short_description: z.string(),
  description: z.string(),
  student_name: z.string(),
  code_url: z.string().nullable(),
  proposal_id: z.string(),
  project_url: z.string(),
})

/** Same field names as the old JSON-backed pages, so the GSoC components are unchanged. */
export const gsocOrgSummary = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  image_url: z.string(),
  image_background_color: z.string(),
  category: z.string(),
  num_projects: z.number(),
  topics: z.array(z.string()),
  technologies: z.array(z.string()),
  years: z.array(z.number()),
  github_org: z.string().nullable(),
})

export const gsocOrgDetails = gsocOrgSummary.extend({
  url: z.string(),
  projects_url: z.string(),
  ideas_url: z.string(),
  guide_url: z.string(),
  irc_channel: z.string(),
  contact_email: z.string(),
  mailing_list: z.string(),
  twitter_url: z.string(),
  blog_url: z.string(),
  facebook_url: z.string(),
  projects: z.array(gsocProject),
  totalProjectsAcrossYears: z.number(),
  projectsByYear: z.record(z.array(gsocProject)),
})

export const gsocChartPoint = z.object({ year: z.number(), projects: z.number(), organizations: z.number() })

const slugParam = z.object({ key: z.string().min(1).max(200) })

export const discoveryRoutes = {
  issues: defineRoute({
    method: "GET",
    path: "/issues",
    access: "public",
    feature: "issues",
    query: issueFilters.extend({ cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(25) }),
    response: page(issueItem).extend({ total: z.number() }),
  }),
  issuesLive: defineRoute({
    method: "GET",
    path: "/issues/live",
    access: "user",
    feature: "issues",
    query: z.object({ q: z.string().trim().min(2).max(200), page: z.coerce.number().int().min(1).max(10).default(1) }),
    response: z.object({ items: z.array(issueItem), total: z.number(), cached: z.boolean() }),
  }),
  savedFilters: defineRoute({ method: "GET", path: "/me/saved-filters", access: "user", feature: "issues", response: z.object({ items: z.array(savedFilter) }) }),
  createSavedFilter: defineRoute({
    method: "POST",
    path: "/me/saved-filters",
    access: "user",
    feature: "issues",
    body: z.object({ name: z.string().trim().min(1).max(60), query: issueFilters.partial(), alert: z.enum(["none", "weekly"]).default("none") }),
    response: z.object({ item: savedFilter }),
  }),
  deleteSavedFilter: defineRoute({
    method: "DELETE",
    path: "/me/saved-filters/:id",
    access: "user",
    feature: "issues",
    params: z.object({ id: z.string().uuid() }),
    response: z.object({ ok: z.literal(true) }),
  }),
  seenSavedFilter: defineRoute({
    method: "POST",
    path: "/me/saved-filters/:id/seen",
    access: "user",
    feature: "issues",
    params: z.object({ id: z.string().uuid() }),
    response: z.object({ ok: z.literal(true) }),
  }),

  repos: defineRoute({
    method: "GET",
    path: "/repos",
    access: "public",
    feature: "repos",
    query: repoFilters.extend({ cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(25) }),
    response: page(repoItem).extend({ total: z.number() }),
  }),
  reposTrending: defineRoute({
    method: "GET",
    path: "/repos/trending",
    access: "public",
    feature: "repos",
    query: z.object({ window: z.enum(["1", "7", "30"]).default("7"), language: shortText.optional(), limit: z.coerce.number().int().min(1).max(100).default(25) }),
    response: z.object({ items: z.array(repoItem.extend({ starsGained: z.number() })), window: z.number(), asOf: z.string().nullable() }),
  }),

  gsocOrgs: defineRoute({
    method: "GET",
    path: "/gsoc/orgs",
    access: "public",
    feature: "gsoc",
    query: z.object({
      year: z.coerce.number().int().min(2005).max(2100).optional(),
      category: shortText.optional(),
      tech: shortText.optional(),
      topic: shortText.optional(),
      minYears: z.coerce.number().int().min(1).max(30).optional(),
      q: shortText.optional(),
    }),
    response: z.object({
      organizations: z.array(gsocOrgSummary),
      years: z.array(z.number()),
      facets: z.object({ categories: z.array(z.string()), technologies: z.array(z.string()), topics: z.array(z.string()) }),
    }),
  }),
  gsocOrg: defineRoute({
    method: "GET",
    path: "/gsoc/orgs/:key",
    access: "public",
    feature: "gsoc",
    params: slugParam,
    response: z.object({
      organization: gsocOrgDetails,
      chartData: z.array(gsocChartPoint),
      topRepos: z.array(repoItem),
      beginnerIssues: z.array(issueItem),
    }),
  }),
  gsocOverview: defineRoute({
    method: "GET",
    path: "/gsoc/overview",
    access: "public",
    feature: "gsoc",
    response: z.object({
      chartData: z.array(gsocChartPoint),
      stats: z.object({
        totalYears: z.number(),
        totalProjects: z.number(),
        totalOrganizations: z.number(),
        uniqueOrganizations: z.number(),
        avgProjectsPerYear: z.number(),
        avgOrganizationsPerYear: z.number(),
        yearWithMostProjects: z.object({ year: z.number(), totalProjects: z.number(), totalOrganizations: z.number() }),
        yearWithMostOrgs: z.object({ year: z.number(), totalProjects: z.number(), totalOrganizations: z.number() }),
      }),
    }),
  }),
  adminGsocOrg: defineRoute({
    method: "PATCH",
    path: "/admin/gsoc/orgs/:key",
    access: "admin",
    params: slugParam,
    body: z.object({ githubOrg: z.string().regex(/^[A-Za-z0-9-]{1,39}$/).nullable() }),
    response: z.object({ ok: z.literal(true), linkedRepos: z.number() }),
  }),
} as const
