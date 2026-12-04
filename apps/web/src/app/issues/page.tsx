import Link from 'next/link'
import { ApiError } from '@devquest/api-client'
import { issueFilters } from '@devquest/contracts'
import Header from '@/components/layout/Header'
import { publicApi } from '@/lib/api/server'
import { IssueList } from '@/components/discovery/IssueList'
import { Check, Choice, Field, FilterForm } from '@/components/discovery/FilterForm'
import { flat, qs } from '@/components/discovery/types'
import { SavedFilters } from './saved-filters'
import { LiveSearch } from './live-search'

export const dynamic = 'force-dynamic'

/**
 * Issues and bounties from the ingested tables: one query against Postgres, no live GitHub
 * calls. Signed-in users can save the current filter and search GitHub for anything
 * the local data doesn't cover.
 */
export default async function IssuesPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const sp = flat(searchParams)
  const parsed = issueFilters.safeParse(sp)
  const filters = parsed.success ? parsed.data : issueFilters.parse({})
  const cursor = sp.cursor

  let result
  let disabled = false
  try {
    result = await publicApi({ revalidate: 120, tags: ['issues'] }).call('issues', { query: { ...filters, cursor, limit: 25 } as never })
  } catch (error) {
    if (error instanceof ApiError && error.code === 'feature_disabled') disabled = true
    else throw error
  }

  const current = Object.fromEntries(Object.entries(sp).filter(([k, v]) => k !== 'cursor' && v)) as Record<string, string>

  return (
    <>
      <Header />
      <main className="container mx-auto max-w-5xl space-y-6 px-4 py-10">
        <div>
          <h1 className="text-3xl font-bold">Hunt issues</h1>
          <p className="text-muted-foreground">Bounties and beginner-friendly issues collected from GitHub labels and bounty platforms, refreshed every few hours.</p>
        </div>

        <FilterForm action="/issues">
          <Field label="Search titles" name="q" value={sp.q} placeholder="e.g. docs, parser" />
          <Field label="Language" name="language" value={sp.language} placeholder="TypeScript" />
          <Choice label="Bounty" name="bounty" value={sp.bounty} options={[['', 'Any'], ['true', 'Bounties only'], ['false', 'No bounty']]} />
          <Field label="Min amount (USD)" name="minAmount" value={sp.minAmount} type="number" />
          <Choice label="Difficulty" name="difficulty" value={sp.difficulty} options={[['', 'Any'], ['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']]} />
          <Field label="Label" name="label" value={sp.label} placeholder="good first issue" />
          <Field label="Org" name="org" value={sp.org} placeholder="vercel" />
          <Field label="Repo topic" name="topic" value={sp.topic} placeholder="cli" />
          <Field label="Min repo stars" name="minRepoStars" value={sp.minRepoStars} type="number" />
          <Field label="Max comments" name="maxComments" value={sp.maxComments} type="number" />
          <Choice label="Opened within" name="maxAgeDays" value={sp.maxAgeDays} options={[['', 'Any time'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', 'A year']]} />
          <Choice label="GSoC orgs" name="gsoc" value={sp.gsoc} options={[['', 'Any repo'], ['any', 'GSoC orgs only']]} />
          <Choice label="Sort" name="sort" value={sp.sort} options={[['newest', 'Newest'], ['amount', 'Bounty amount'], ['stars', 'Repo stars'], ['active', 'Recently active']]} />
          <Check label="Unassigned only" name="unassigned" checked={sp.unassigned === 'true'} />
          <Check label="No linked PR" name="noLinkedPr" checked={sp.noLinkedPr === 'true'} />
        </FilterForm>

        {!parsed.success && <p className="text-sm text-destructive">Some filters were invalid and were ignored.</p>}

        <SavedFilters current={current} />

        {disabled ? (
          <p className="py-10 text-center text-muted-foreground">Issue hunting is not turned on yet.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {result!.total >= 10_000 ? '10,000+' : result!.total.toLocaleString('en')} open issues
            </p>
            <IssueList items={result!.items} />
            <div className="flex justify-between text-sm">
              {cursor ? <Link className="underline" href={`/issues${qs(current)}`}>Back to first page</Link> : <span />}
              {result!.nextCursor && (
                <Link className="underline" href={`/issues${qs({ ...current, cursor: result!.nextCursor })}`}>
                  Next page
                </Link>
              )}
            </div>
            {sp.q && <LiveSearch q={sp.q} />}
          </>
        )}
      </main>
    </>
  )
}
