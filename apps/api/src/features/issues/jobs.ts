import { z } from "zod"
import { and, asc, eq, sql } from "drizzle-orm"
import { issueFilters } from "@devquest/contracts"
import { difficultyFromLabels, hasBountyLabel, parseBounty } from "@devquest/core"
import { issues, savedFilters } from "@devquest/db"
import type { JobDefinition, SourcedIssue } from "@devquest/ports"
import type { Container } from "../../composition-root"
import { withHealth } from "../health"
import { linkIssuesToRepos } from "../repos/jobs"
import { issueWhere } from "./query"

export const issueKey = (repoFullName: string, number: number) => `${repoFullName.toLowerCase()}#${number}`

/** Bounty for an issue: the platform's figure when there is one, else the parser's best guess. */
export function bountyOf(i: Pick<SourcedIssue, "bounty" | "hints" | "labels" | "title">) {
  const parsed = i.bounty ?? parseBounty(i.hints ?? [...i.labels.map((text) => ({ text, kind: "label" as const })), ...(i.title ? [{ text: i.title, kind: "title" as const }] : [])])
  return { parsed, isBounty: !!i.bounty || !!parsed || hasBountyLabel(i.labels) }
}

/** Upserts issues from one source. Sources merge: a later source never erases another's facts. */
export async function upsertIssues(c: Container, source: string, items: SourcedIssue[]) {
  const now = new Date()
  for (let i = 0; i < items.length; i += 200) {
    const chunk = items.slice(i, i + 200)
    const seen = new Set<string>()
    const values = chunk.flatMap((it) => {
      const key = issueKey(it.repoFullName, it.number)
      if (seen.has(key)) return []
      seen.add(key)
      const { parsed, isBounty } = bountyOf(it)
      return [
        {
          key,
          githubId: it.githubId,
          repoFullName: it.repoFullName,
          repoOwner: it.repoFullName.split("/")[0],
          number: it.number,
          title: it.title ?? `${it.repoFullName}#${it.number}`,
          url: it.url,
          state: it.state,
          labels: it.labels,
          difficulty: difficultyFromLabels(it.labels),
          author: it.author,
          assignees: it.assignees,
          comments: it.comments,
          linkedPr: it.linkedPr,
          isBounty,
          bountyAmountCents: parsed?.amountCents ?? null,
          bountyCurrency: parsed?.currency ?? null,
          bountyConfidence: parsed?.confidence ?? null,
          sources: [source],
          issueCreatedAt: it.createdAt ? new Date(it.createdAt) : null,
          issueUpdatedAt: it.updatedAt ? new Date(it.updatedAt) : null,
          lastSeenAt: now,
          // Titleless rows (Algora) go to the front of the state queue to get their title.
          stateCheckedAt: it.title ? now : null,
        },
      ]
    })
    if (!values.length) continue
    await c.db
      .insert(issues)
      .values(values)
      .onConflictDoUpdate({
        target: issues.key,
        set: {
          githubId: sql`coalesce(excluded.github_id, ${issues.githubId})`,
          // A placeholder title never replaces a real one.
          title: sql`case when excluded.title = ${issues.repoFullName} || '#' || ${issues.number} then ${issues.title} else excluded.title end`,
          labels: sql`case when cardinality(excluded.labels) > 0 then excluded.labels else ${issues.labels} end`,
          difficulty: sql`coalesce(excluded.difficulty, ${issues.difficulty})`,
          author: sql`coalesce(excluded.author, ${issues.author})`,
          assignees: sql`greatest(excluded.assignees, case when excluded.github_id is null then ${issues.assignees} else 0 end)`,
          comments: sql`greatest(excluded.comments, ${issues.comments})`,
          isBounty: sql`excluded.is_bounty or ${issues.isBounty}`,
          bountyAmountCents: sql`case when coalesce(excluded.bounty_confidence, 0) >= coalesce(${issues.bountyConfidence}, 0) then excluded.bounty_amount_cents else ${issues.bountyAmountCents} end`,
          bountyCurrency: sql`case when coalesce(excluded.bounty_confidence, 0) >= coalesce(${issues.bountyConfidence}, 0) then excluded.bounty_currency else ${issues.bountyCurrency} end`,
          bountyConfidence: sql`greatest(excluded.bounty_confidence, ${issues.bountyConfidence})`,
          sources: sql`(select array(select distinct unnest(${issues.sources} || excluded.sources)))`,
          issueCreatedAt: sql`coalesce(${issues.issueCreatedAt}, excluded.issue_created_at)`,
          issueUpdatedAt: sql`greatest(excluded.issue_updated_at, ${issues.issueUpdatedAt})`,
          lastSeenAt: now,
        },
      })
  }
}

/** Open beginner issues per repo, shown as "has good first issues" on repo pages. */
export async function recountGoodFirstIssues(c: Container) {
  await c.db.execute(sql`
    update dq.repos r set good_first_issues = x.n
    from (
      select r2.id, count(i.key) filter (where i.state = 'open' and i.difficulty = 'beginner' and i.assignees = 0)::int as n
      from dq.repos r2 left join dq.issues i on i.repo_id = r2.id
      group by r2.id
    ) x
    where x.id = r.id and r.good_first_issues <> x.n
  `)
}

const ingestPayload = z.object({ source: z.string().optional(), limit: z.number().int().min(1).max(5000).optional() })

/** issues.ingest: one job per source (fan-out when no source is given). */
export function issuesIngestJob(c: Container): JobDefinition<z.infer<typeof ingestPayload>> {
  return {
    name: "issues.ingest",
    schema: ingestPayload,
    retry: { attempts: 3, backoff: "exponential", delayMs: 60_000 },
    concurrency: { key: (p) => p.source ?? "all", limit: 1 },
    async handler({ source, limit = 1000 }, ctx) {
      if (!source) {
        for (const s of c.discovery.issueSources) await ctx.enqueue("issues.ingest", { source: s.name, limit }, { dedupeKey: `issues.ingest:${s.name}` })
        return
      }
      const adapter = c.discovery.issueSources.find((s) => s.name === source)
      if (!adapter) throw new Error(`Unknown issue source ${source}`)
      const items = await withHealth(c, adapter.name, () => adapter.fetch({ limit, since: new Date(Date.now() - 7 * 86_400_000) }))
      await upsertIssues(c, adapter.name, items)
      await linkIssuesToRepos(c)
      await recountGoodFirstIssues(c)
      ctx.log.info(`issues.ingest ${source}: ${items.length} issues`)
    },
  }
}

const refreshPayload = z.object({ batch: z.number().int().min(1).max(2000).optional() })

/**
 * issues.refresh-state: re-checks the open issues checked longest ago, so closed ones drop
 * out and assignment, comments and linked PRs stay current. Titles for Algora rows land here.
 */
export function issuesRefreshStateJob(c: Container): JobDefinition<z.infer<typeof refreshPayload>> {
  return {
    name: "issues.refresh-state",
    schema: refreshPayload,
    concurrency: { limit: 1 },
    async handler({ batch = 250 }, ctx) {
      const rows = await c.db
        .select({ key: issues.key, repoFullName: issues.repoFullName, number: issues.number, labels: issues.labels, bountyConfidence: issues.bountyConfidence })
        .from(issues)
        .where(eq(issues.state, "open"))
        .orderBy(sql`${issues.stateCheckedAt} asc nulls first`, asc(issues.key))
        .limit(batch)
      if (!rows.length) return
      const states = await withHealth(c, "issues:state", () => c.discovery.issueState.read(rows))
      let closed = 0
      const now = new Date()
      for (const r of rows) {
        const s = states.get(r.key)
        if (s === undefined) continue
        if (s === null || s.state === "closed") {
          await c.db.update(issues).set({ state: "closed", stateCheckedAt: now }).where(eq(issues.key, r.key))
          closed++
          continue
        }
        const labels = s.labels ?? r.labels
        const reparse = (r.bountyConfidence ?? 0) < 1 ? bountyOf({ labels, title: s.title ?? null, bounty: null }) : null
        await c.db
          .update(issues)
          .set({
            title: s.title ?? undefined,
            githubId: s.githubId ?? undefined,
            labels,
            difficulty: difficultyFromLabels(labels),
            assignees: s.assignees,
            comments: s.comments,
            linkedPr: s.linkedPr,
            issueUpdatedAt: s.updatedAt ? new Date(s.updatedAt) : undefined,
            stateCheckedAt: now,
            ...(reparse
              ? {
                  isBounty: sql`${issues.isBounty} or ${reparse.isBounty}`,
                  ...(reparse.parsed ? { bountyAmountCents: reparse.parsed.amountCents, bountyCurrency: reparse.parsed.currency, bountyConfidence: reparse.parsed.confidence } : {}),
                }
              : {}),
          })
          .where(eq(issues.key, r.key))
      }
      await recountGoodFirstIssues(c)
      ctx.log.info(`issues.refresh-state: checked ${rows.length}, closed ${closed}`)
    },
  }
}

const empty = z.object({}).passthrough() as unknown as z.ZodType<Record<string, never>>

/**
 * issues.alerts: weekly. Counts new matches for each saved filter with an alert since it was
 * last seen; the web shows them in-app. Email goes through the Mailer port once an adapter
 * is wired (open decision).
 */
export function issuesAlertsJob(c: Container): JobDefinition<Record<string, never>> {
  return {
    name: "issues.alerts",
    schema: empty,
    concurrency: { limit: 1 },
    async handler(_p, ctx) {
      const filters = await c.db.select().from(savedFilters).where(eq(savedFilters.alert, "weekly"))
      for (const f of filters) {
        const parsed = issueFilters.partial().safeParse(f.query)
        if (!parsed.success) continue
        const where = and(issueWhere(parsed.data), sql`${issues.firstSeenAt} > ${f.lastCheckedAt}`)
        const [{ n }] = (await c.db.execute(sql`select count(*)::int as n from (select 1 from dq.issues left join dq.repos on repos.id = issues.repo_id where ${where} limit 1000) t`)).rows as { n: number }[]
        await c.db.update(savedFilters).set({ newMatches: n }).where(eq(savedFilters.id, f.id))
      }
      ctx.log.info(`issues.alerts: ${filters.length} saved filters checked`)
    },
  }
}
