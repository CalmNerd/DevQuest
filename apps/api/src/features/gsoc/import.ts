import { existsSync } from "node:fs"
import { readFile, readdir } from "node:fs/promises"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { z } from "zod"
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm"
import { githubOrgFromUrls, slugify } from "@devquest/core"
import { gsocOrgs, gsocOrgYears, gsocProjects, repos } from "@devquest/db"
import type { JobDefinition } from "@devquest/ports"
import type { Container } from "../../composition-root"

/** Shape of the yearly archive files (the same files the old pages read from src/). */
const project = z.object({
  title: z.string(),
  short_description: z.string().nullish(),
  description: z.string().nullish(),
  student_name: z.string().nullish(),
  code_url: z.string().nullish(),
  proposal_id: z.string().nullish(),
  project_url: z.string().nullish(),
})
const org = z.object({
  name: z.string().min(1),
  description: z.string().nullish(),
  url: z.string().nullish(),
  image_url: z.string().nullish(),
  image_background_color: z.string().nullish(),
  category: z.string().nullish(),
  projects_url: z.string().nullish(),
  ideas_url: z.string().nullish(),
  guide_url: z.string().nullish(),
  topics: z.array(z.string()).default([]),
  technologies: z.array(z.string()).default([]),
  irc_channel: z.string().nullish(),
  contact_email: z.string().nullish(),
  mailing_list: z.string().nullish(),
  twitter_url: z.string().nullish(),
  blog_url: z.string().nullish(),
  facebook_url: z.string().nullish(),
  num_projects: z.number().int().default(0),
  projects: z.array(project).default([]),
})
export const gsocYearFile = z.object({ year: z.number().int(), organizations: z.array(org) })
export type GsocYearFile = z.infer<typeof gsocYearFile>

/**
 * The org's own URL if it is on github.com. Otherwise the owner that at least three of its
 * projects' code links share (a single code link is usually the student's fork).
 */
function guessGithubOrg(o: z.infer<typeof org>): string | null {
  const direct = githubOrgFromUrls([o.url])
  if (direct) return direct
  const counts = new Map<string, number>()
  for (const p of o.projects) {
    const owner = githubOrgFromUrls([p.code_url])
    if (owner) counts.set(owner.toLowerCase(), (counts.get(owner.toLowerCase()) ?? 0) + 1)
  }
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1])
  return best && best[1] >= 3 ? best[0] : null
}

const LINK_KEYS = ["ideas_url", "guide_url", "irc_channel", "contact_email", "mailing_list", "twitter_url", "blog_url", "facebook_url"] as const

/**
 * Upserts one year. Org rows keep the newest year's description and links; topics and
 * technologies are merged across years. Safe to re-run: projects are keyed by proposal id.
 */
export async function importGsocYear(c: Container, file: GsocYearFile) {
  const { year } = file
  let orgCount = 0
  let projectCount = 0
  await c.db.transaction(async (tx) => {
    const latest = await tx.select({ year: sql<number>`max(${gsocOrgYears.year})` }).from(gsocOrgYears)
    const isNewest = !latest[0]?.year || year >= latest[0].year
    for (const o of file.organizations) {
      const slug = slugify(o.name) || `org-${orgCount}`
      const links = Object.fromEntries(LINK_KEYS.map((k) => [k, o[k] ?? ""]).filter(([, v]) => v)) as Record<string, string>
      const guessed = guessGithubOrg(o)
      const base = {
        slug,
        name: o.name,
        description: o.description ?? "",
        url: o.url ?? null,
        imageUrl: o.image_url ?? null,
        imageBackgroundColor: o.image_background_color ?? null,
        category: o.category ?? null,
        topics: o.topics,
        technologies: o.technologies,
        links,
      }
      // Same org, slightly different name across years ("Joomla!" / "Joomla"): match by name, then slug.
      const [existing] = await tx
        .select({ id: gsocOrgs.id })
        .from(gsocOrgs)
        .where(or(eq(gsocOrgs.name, o.name), eq(gsocOrgs.slug, slug)))
        .orderBy(sql`${gsocOrgs.name} = ${o.name} desc`)
        .limit(1)
      let row: { id: number }
      if (existing) {
        row = existing
        await tx
          .update(gsocOrgs)
          .set({
            ...(isNewest ? { description: base.description, url: base.url, imageUrl: base.imageUrl, imageBackgroundColor: base.imageBackgroundColor, category: base.category, links } : {}),
            topics: sql`(select array(select distinct unnest(${gsocOrgs.topics} || ${sql.param(o.topics)}::text[])))`,
            technologies: sql`(select array(select distinct unnest(${gsocOrgs.technologies} || ${sql.param(o.technologies)}::text[])))`,
            // An admin's mapping wins; otherwise fill a missing auto guess.
            githubOrg: sql`case when ${gsocOrgs.githubOrgSource} = 'admin' then ${gsocOrgs.githubOrg} else coalesce(${gsocOrgs.githubOrg}, ${guessed}) end`,
            githubOrgSource: sql`case when ${gsocOrgs.githubOrgSource} = 'admin' then 'admin' when coalesce(${gsocOrgs.githubOrg}, ${guessed}) is null then null else 'auto' end`,
            updatedAt: new Date(),
          })
          .where(eq(gsocOrgs.id, existing.id))
      } else {
        // Guard against a slug taken by a renamed org: number the later one.
        const taken = new Set((await tx.select({ slug: gsocOrgs.slug }).from(gsocOrgs).where(sql`${gsocOrgs.slug} like ${`${slug}%`}`)).map((r) => r.slug))
        let unique = slug
        for (let n = 2; taken.has(unique); n++) unique = `${slug}-${n}`
        ;[row] = await tx
          .insert(gsocOrgs)
          .values({ ...base, slug: unique, githubOrg: guessed, githubOrgSource: guessed ? "auto" : null })
          .returning({ id: gsocOrgs.id })
      }
      await tx
        .insert(gsocOrgYears)
        .values({ orgId: row.id, year, projectsCount: o.num_projects || o.projects.length, projectsUrl: o.projects_url ?? null })
        .onConflictDoUpdate({ target: [gsocOrgYears.orgId, gsocOrgYears.year], set: { projectsCount: o.num_projects || o.projects.length, projectsUrl: o.projects_url ?? null } })
      for (const [i, p] of o.projects.entries()) {
        const id = `${year}:${p.proposal_id || `${slug}-${i}`}`
        await tx
          .insert(gsocProjects)
          .values({
            id,
            orgId: row.id,
            year,
            title: p.title,
            shortDescription: p.short_description ?? "",
            description: p.description ?? "",
            studentName: p.student_name ?? null,
            codeUrl: p.code_url ?? null,
            projectUrl: p.project_url ?? null,
          })
          .onConflictDoNothing()
        projectCount++
      }
      orgCount++
    }
  })
  const linked = await linkReposToGsoc(c)
  return { year, orgs: orgCount, projects: projectCount, linkedRepos: linked }
}

/** Sets repos.gsoc_org_id from each org's GitHub org. Returns how many repos are linked. */
export async function linkReposToGsoc(c: Container, orgIds?: number[]) {
  if (orgIds?.length) {
    await c.db.update(repos).set({ gsocOrgId: null }).where(inArray(repos.gsocOrgId, orgIds))
  }
  await c.db.execute(sql`
    update dq.repos r set gsoc_org_id = g.id
    from dq.gsoc_orgs g
    where g.github_org is not null and lower(r.owner) = lower(g.github_org) and r.gsoc_org_id is distinct from g.id
  `)
  const [{ n }] = await c.db.select({ n: sql<number>`count(*)::int` }).from(repos).where(sql`${repos.gsocOrgId} is not null`)
  return n
}

/** A relative GSOC_DATA_DIR is looked up from the working directory upwards (apps/api → repo root). */
export function resolveDataDir(dir: string): string {
  if (isAbsolute(dir)) return dir
  for (let at = process.cwd(); ; at = dirname(at)) {
    const candidate = resolve(at, dir)
    if (existsSync(candidate)) return candidate
    if (dirname(at) === at) return resolve(process.cwd(), dir)
  }
}

export async function readYearFile(dir: string, year: number): Promise<GsocYearFile> {
  return gsocYearFile.parse(JSON.parse(await readFile(join(resolveDataDir(dir), `gsoc_${year}.json`), "utf8")))
}

export async function availableYearFiles(dir: string): Promise<number[]> {
  const files = await readdir(resolveDataDir(dir)).catch(() => [] as string[])
  return files
    .map((f) => /^gsoc_(\d{4})\.json$/.exec(f)?.[1])
    .filter((y): y is string => !!y)
    .map(Number)
    .sort()
}

const importPayload = z.object({ year: z.number().int().min(2005).max(2100), url: z.string().url().optional() })

/**
 * gsoc.import-year: adds one year. Reads GSOC_DATA_DIR/gsoc_<year>.json, or `url` when
 * Google publishes a new year somewhere else (same JSON shape).
 */
export function gsocImportYearJob(c: Container): JobDefinition<z.infer<typeof importPayload>> {
  return {
    name: "gsoc.import-year",
    schema: importPayload,
    concurrency: { limit: 1 },
    async handler({ year, url }, ctx) {
      let file: GsocYearFile
      if (url) {
        const res = await c.fetch(url)
        if (!res.ok) throw new Error(`GSoC ${year}: HTTP ${res.status}`)
        file = gsocYearFile.parse(await res.json())
      } else {
        file = await readYearFile(c.env.GSOC_DATA_DIR, year)
      }
      if (file.year !== year) throw new Error(`File is for ${file.year}, not ${year}`)
      const result = await importGsocYear(c, file)
      ctx.log.info(`gsoc.import-year ${year}: ${result.orgs} orgs, ${result.projects} projects`)
    },
  }
}

/** Orgs whose GitHub org is still unknown, for the admin mapping list. */
export const unmappedOrgs = (c: Container) =>
  c.db.select({ slug: gsocOrgs.slug, name: gsocOrgs.name, url: gsocOrgs.url }).from(gsocOrgs).where(and(isNull(gsocOrgs.githubOrg), or(isNull(gsocOrgs.githubOrgSource), eq(gsocOrgs.githubOrgSource, "auto"))))
