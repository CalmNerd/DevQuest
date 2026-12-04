import Link from 'next/link'
import { ApiError } from '@devquest/api-client'
import { repoFilters } from '@devquest/contracts'
import { publicApi } from '@/lib/api/server'
import { RepoList } from '@/components/discovery/RepoList'
import { Check, Choice, Field, FilterForm } from '@/components/discovery/FilterForm'
import { flat, qs } from '@/components/discovery/types'

export const dynamic = 'force-dynamic'

/** Crawled repositories with filters, answered from Postgres. */
export default async function ExploreRepos({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const sp = flat(searchParams)
  const parsed = repoFilters.safeParse(sp)
  const filters = parsed.success ? parsed.data : repoFilters.parse({})
  let result
  try {
    result = await publicApi({ revalidate: 300, tags: ['repos'] }).call('repos', { query: { ...filters, cursor: sp.cursor, limit: 30 } as never })
  } catch (error) {
    if (error instanceof ApiError && error.code === 'feature_disabled') return <p className="p-10 text-center text-muted-foreground">Repository explorer is not turned on yet.</p>
    throw error
  }
  const current = Object.fromEntries(Object.entries(sp).filter(([k, v]) => k !== 'cursor' && v)) as Record<string, string>

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold">Explore repositories</h1>
        <p className="text-muted-foreground">Popular repositories crawled from GitHub. Filter by language, topic, license, stars, activity and GSoC.</p>
      </div>
      <FilterForm action="/repositories/explore">
        <Field label="Search" name="q" value={sp.q} placeholder="name or description" />
        <Field label="Language" name="language" value={sp.language} placeholder="Rust" />
        <Field label="Topic" name="topic" value={sp.topic} placeholder="machine-learning" />
        <Field label="License" name="license" value={sp.license} placeholder="MIT" />
        <Field label="Min stars" name="minStars" value={sp.minStars} type="number" />
        <Field label="Max stars" name="maxStars" value={sp.maxStars} type="number" />
        <Field label="Min forks" name="minForks" value={sp.minForks} type="number" />
        <Field label="Org" name="org" value={sp.org} placeholder="microsoft" />
        <Field label="Created after" name="createdAfter" value={sp.createdAfter} type="date" />
        <Field label="Pushed after" name="pushedAfter" value={sp.pushedAfter} type="date" />
        <Choice label="GSoC" name="gsoc" value={sp.gsoc} options={[['', 'Any repo'], ['any', 'GSoC orgs only']]} />
        <Choice label="Sort" name="sort" value={sp.sort} options={[['stars', 'Stars'], ['forks', 'Forks'], ['pushed', 'Recently pushed'], ['created', 'Newest']]} />
        <Check label="Has good first issues" name="hasGoodFirstIssues" checked={sp.hasGoodFirstIssues === 'true'} />
        <Check label="Include archived" name="archived" checked={sp.archived === 'true'} />
      </FilterForm>
      {!parsed.success && <p className="text-sm text-destructive">Some filters were invalid and were ignored.</p>}
      <p className="text-sm text-muted-foreground">{result.total >= 10_000 ? '10,000+' : result.total.toLocaleString('en')} repositories</p>
      <RepoList items={result.items} />
      <div className="flex justify-between text-sm">
        {sp.cursor ? <Link className="underline" href={`/repositories/explore${qs(current)}`}>Back to first page</Link> : <span />}
        {result.nextCursor && (
          <Link className="underline" href={`/repositories/explore${qs({ ...current, cursor: result.nextCursor })}`}>
            Next page
          </Link>
        )}
      </div>
    </div>
  )
}
