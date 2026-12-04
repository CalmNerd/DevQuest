import Link from 'next/link'
import { ApiError } from '@devquest/api-client'
import { publicApi } from '@/lib/api/server'
import { RepoList } from '@/components/discovery/RepoList'
import { flat, qs } from '@/components/discovery/types'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const WINDOWS = [
  ['1', 'Today'],
  ['7', 'This week'],
  ['30', 'This month'],
] as const

/** Trending from our own daily star history: the repos that gained the most stars. */
export default async function TrendingRepos({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const sp = flat(searchParams)
  const window = (['1', '7', '30'] as const).find((w) => w === sp.window) ?? '7'
  const language = sp.language?.slice(0, 80) || undefined
  let result
  try {
    result = await publicApi({ revalidate: 900, tags: ['repos'] }).call('reposTrending', { query: { window, language, limit: 50 } })
  } catch (error) {
    if (error instanceof ApiError && error.code === 'feature_disabled') return <p className="p-10 text-center text-muted-foreground">Trending is not turned on yet.</p>
    throw error
  }
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold">Trending repositories</h1>
        <p className="text-muted-foreground">Ranked by stars gained, from DevQuest&apos;s daily star history{result.asOf ? ` (as of ${result.asOf})` : ''}.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {WINDOWS.map(([w, label]) => (
          <Link key={w} href={`/repositories/trending${qs({ window: w, language })}`} className={cn('rounded-md px-3 py-1 text-sm', w === window ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted')}>
            {label}
          </Link>
        ))}
        <form action="/repositories/trending" className="ml-auto flex gap-2">
          <input type="hidden" name="window" value={window} />
          <input className="rounded-md border bg-background px-3 py-1 text-sm" name="language" defaultValue={language ?? ''} placeholder="Language" />
          <button className="rounded-md border px-3 py-1 text-sm" type="submit">
            Filter
          </button>
        </form>
      </div>
      <RepoList items={result.items} gained={window === '1' ? 'today' : `in ${window} days`} empty="Not enough star history yet. Trending fills in after a few daily snapshots." />
    </div>
  )
}
