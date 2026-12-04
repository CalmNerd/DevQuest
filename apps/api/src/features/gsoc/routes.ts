import type { Hono } from "hono"
import { and, asc, desc, eq, sql } from "drizzle-orm"
import { routes } from "@devquest/contracts"
import { gsocOrgs, gsocOrgYears, gsocProjects, issues, repos } from "@devquest/db"
import type { Container } from "../../composition-root"
import { notFound } from "../../http/errors"
import { mount, type AppEnv } from "../../http/router"
import { issueColumns, repoColumns, toIssueItem, toRepoItem } from "../issues/query"
import { linkReposToGsoc } from "./import"

const CACHE = "public, s-maxage=3600, stale-while-revalidate=86400"

/** Orgs with their years and total projects, one row each (about 700 orgs over 10 years). */
async function summaries(c: Container) {
  const rows = await c.db
    .select({
      id: gsocOrgs.id,
      slug: gsocOrgs.slug,
      name: gsocOrgs.name,
      description: gsocOrgs.description,
      imageUrl: gsocOrgs.imageUrl,
      imageBackgroundColor: gsocOrgs.imageBackgroundColor,
      category: gsocOrgs.category,
      topics: gsocOrgs.topics,
      technologies: gsocOrgs.technologies,
      githubOrg: gsocOrgs.githubOrg,
      years: sql<number[]>`array_agg(${gsocOrgYears.year} order by ${gsocOrgYears.year} desc)`,
      projects: sql<number>`sum(${gsocOrgYears.projectsCount})::int`,
    })
    .from(gsocOrgs)
    .innerJoin(gsocOrgYears, eq(gsocOrgYears.orgId, gsocOrgs.id))
    .groupBy(gsocOrgs.id)
    .orderBy(desc(sql`sum(${gsocOrgYears.projectsCount})`), asc(gsocOrgs.name))
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    image_url: r.imageUrl ?? "",
    image_background_color: r.imageBackgroundColor ?? "#ffffff",
    category: r.category ?? "",
    num_projects: r.projects,
    topics: r.topics,
    technologies: r.technologies,
    years: r.years,
    github_org: r.githubOrg,
  }))
}

async function findOrg(c: Container, key: string) {
  const [org] = await c.db
    .select()
    .from(gsocOrgs)
    .where(sql`${gsocOrgs.slug} = ${key.toLowerCase()} or lower(${gsocOrgs.name}) = lower(${key})`)
    .limit(1)
  if (!org) throw notFound("No GSoC organization with that name")
  return org
}

export function gsocRoutes(app: Hono<AppEnv>, c: Container) {
  mount(app, c, routes.gsocOrgs, async ({ ctx, query }) => {
    const all = await summaries(c)
    const lower = (xs: string[]) => xs.map((x) => x.toLowerCase())
    const organizations = all
      .filter((o) => !query.year || o.years.includes(query.year))
      .filter((o) => !query.category || o.category.toLowerCase() === query.category.toLowerCase())
      .filter((o) => !query.tech || lower(o.technologies).includes(query.tech.toLowerCase()))
      .filter((o) => !query.topic || lower(o.topics).includes(query.topic.toLowerCase()))
      .filter((o) => !query.minYears || o.years.length >= query.minYears)
      .filter((o) => !query.q || o.name.toLowerCase().includes(query.q.toLowerCase()))
      .map(({ id: _id, ...o }) => o)
    const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b))
    ctx.header("Cache-Control", CACHE)
    return {
      organizations,
      years: [...new Set(all.flatMap((o) => o.years))].sort((a, b) => b - a),
      facets: {
        categories: uniq(all.map((o) => o.category)),
        technologies: uniq(all.flatMap((o) => o.technologies)),
        topics: uniq(all.flatMap((o) => o.topics)),
      },
    }
  })

  mount(app, c, routes.gsocOrg, async ({ ctx, params }) => {
    const org = await findOrg(c, params.key)
    const years = await c.db.select().from(gsocOrgYears).where(eq(gsocOrgYears.orgId, org.id)).orderBy(desc(gsocOrgYears.year))
    const projects = await c.db.select().from(gsocProjects).where(eq(gsocProjects.orgId, org.id)).orderBy(desc(gsocProjects.year), asc(gsocProjects.title))
    const toProject = (p: (typeof projects)[number]) => ({
      title: p.title,
      short_description: p.shortDescription,
      description: p.description,
      student_name: p.studentName ?? "",
      code_url: p.codeUrl,
      proposal_id: p.id.split(":").slice(1).join(":"),
      project_url: p.projectUrl ?? "",
    })
    const projectsByYear: Record<string, ReturnType<typeof toProject>[]> = {}
    for (const p of projects) (projectsByYear[p.year] ??= []).push(toProject(p))
    const latest = years[0]?.year
    const links = org.links as Record<string, string>
    const topRepos = await c.db.select(repoColumns).from(repos).leftJoin(gsocOrgs, eq(gsocOrgs.id, repos.gsocOrgId)).where(and(eq(repos.gsocOrgId, org.id), eq(repos.archived, false))).orderBy(desc(repos.stars)).limit(6)
    const beginnerIssues = org.githubOrg
      ? await c.db
          .select(issueColumns)
          .from(issues)
          .leftJoin(repos, eq(repos.id, issues.repoId))
          .where(and(eq(issues.state, "open"), eq(issues.difficulty, "beginner"), eq(issues.assignees, 0), sql`lower(${issues.repoOwner}) = lower(${org.githubOrg})`))
          .orderBy(desc(issues.issueCreatedAt))
          .limit(10)
      : []
    ctx.header("Cache-Control", CACHE)
    return {
      organization: {
        slug: org.slug,
        name: org.name,
        description: org.description,
        image_url: org.imageUrl ?? "",
        image_background_color: org.imageBackgroundColor ?? "#ffffff",
        category: org.category ?? "",
        topics: org.topics,
        technologies: org.technologies,
        github_org: org.githubOrg,
        url: org.url ?? "",
        projects_url: years[0]?.projectsUrl ?? "",
        ideas_url: links.ideas_url ?? "",
        guide_url: links.guide_url ?? "",
        irc_channel: links.irc_channel ?? "",
        contact_email: links.contact_email ?? "",
        mailing_list: links.mailing_list ?? "",
        twitter_url: links.twitter_url ?? "",
        blog_url: links.blog_url ?? "",
        facebook_url: links.facebook_url ?? "",
        years: years.map((y) => y.year),
        num_projects: years.find((y) => y.year === latest)?.projectsCount ?? 0,
        projects: latest ? (projectsByYear[latest] ?? []) : [],
        totalProjectsAcrossYears: years.reduce((s, y) => s + y.projectsCount, 0),
        projectsByYear,
      },
      chartData: [...years].reverse().map((y) => ({ year: y.year, projects: y.projectsCount, organizations: 1 })),
      topRepos: topRepos.map(toRepoItem),
      beginnerIssues: beginnerIssues.map(toIssueItem),
    }
  })

  mount(app, c, routes.gsocOverview, async ({ ctx }) => {
    const perYear = await c.db
      .select({ year: gsocOrgYears.year, projects: sql<number>`sum(${gsocOrgYears.projectsCount})::int`, organizations: sql<number>`count(*)::int` })
      .from(gsocOrgYears)
      .groupBy(gsocOrgYears.year)
      .orderBy(asc(gsocOrgYears.year))
    const [{ unique }] = await c.db.select({ unique: sql<number>`count(*)::int` }).from(gsocOrgs)
    const totalProjects = perYear.reduce((s, y) => s + y.projects, 0)
    const totalOrganizations = perYear.reduce((s, y) => s + y.organizations, 0)
    const n = perYear.length || 1
    const pick = (by: "projects" | "organizations") => {
      const best = perYear.reduce((m, y) => (y[by] > m[by] ? y : m), perYear[0] ?? { year: 0, projects: 0, organizations: 0 })
      return { year: best.year, totalProjects: best.projects, totalOrganizations: best.organizations }
    }
    ctx.header("Cache-Control", CACHE)
    return {
      chartData: perYear,
      stats: {
        totalYears: perYear.length,
        totalProjects,
        totalOrganizations,
        uniqueOrganizations: unique,
        avgProjectsPerYear: Math.round(totalProjects / n),
        avgOrganizationsPerYear: Math.round(totalOrganizations / n),
        yearWithMostProjects: pick("projects"),
        yearWithMostOrgs: pick("organizations"),
      },
    }
  })

  mount(app, c, routes.adminGsocOrg, async ({ params, body }) => {
    const org = await findOrg(c, params.key)
    await c.db.update(gsocOrgs).set({ githubOrg: body.githubOrg, githubOrgSource: "admin", updatedAt: new Date() }).where(eq(gsocOrgs.id, org.id))
    const linkedRepos = await linkReposToGsoc(c, [org.id])
    return { ok: true as const, linkedRepos }
  })
}
