import Link from 'next/link'
import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { ApiError } from '@devquest/api-client'
import { allTimeOnlyMetrics, leaderboardMetrics, leaderboardPeriods } from '@devquest/contracts'
import { publicApi, serverApi } from '@/lib/api/server'
import Header from '@/components/layout/Header'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

type Metric = (typeof leaderboardMetrics)[number]
type Period = (typeof leaderboardPeriods)[number]
type Entry = { rank: number; value: number; previousRank: number | null; user: { login: string; name: string | null; avatarUrl: string | null } }

const METRIC_LABELS: Record<Metric, string> = {
  points: 'Points',
  contributions: 'Contributions',
  streak: 'Streak',
  stars: 'Stars',
  pull_requests: 'Pull requests',
  reviews: 'Reviews',
  game_rating: 'Duel rating',
}
const PERIOD_LABELS: Record<Period, string> = { day: 'Today', week: 'This week', month: 'This month', year: 'This year', rolling30: 'Last 30 days', all: 'All time' }

const pick = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)

function href(params: Record<string, string | undefined>) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][])
  return `/leaderboards?${q}`
}

function RankChange({ rank, previous }: { rank: number; previous: number | null }) {
  if (previous === null) return <span className="text-xs text-muted-foreground">new</span>
  const delta = previous - rank
  if (delta === 0) return <Minus className="h-3 w-3 text-muted-foreground" aria-label="No change" />
  return delta > 0 ? (
    <span className="flex items-center text-xs text-green-600">
      <ArrowUp className="h-3 w-3" aria-hidden />
      {delta}
    </span>
  ) : (
    <span className="flex items-center text-xs text-red-600">
      <ArrowDown className="h-3 w-3" aria-hidden />
      {-delta}
    </span>
  )
}

function Row({ entry, metric, highlight }: { entry: Entry; metric: Metric; highlight?: boolean }) {
  return (
    <li className={cn('flex items-center gap-3 rounded-md px-3 py-2', highlight ? 'bg-primary/10' : 'odd:bg-muted/40')}>
      <span className="w-8 text-right font-semibold tabular-nums">{entry.rank}</span>
      <span className="flex w-8 justify-center">
        <RankChange rank={entry.rank} previous={entry.previousRank} />
      </span>
      <Avatar className="h-8 w-8">
        {entry.user.avatarUrl && <AvatarImage src={entry.user.avatarUrl} alt="" />}
        <AvatarFallback>{entry.user.login.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <Link className="min-w-0 flex-1 truncate hover:underline" href={`/u/${encodeURIComponent(entry.user.login)}`}>
        {entry.user.name ?? entry.user.login} <span className="text-sm text-muted-foreground">@{entry.user.login}</span>
      </Link>
      <span className="tabular-nums">
        {entry.value.toLocaleString('en')} <span className="text-xs text-muted-foreground">{METRIC_LABELS[metric].toLowerCase()}</span>
      </span>
    </li>
  )
}

/**
 * Leaderboards on precomputed rows: pick a metric, a period and a scope. Ended periods are
 * frozen, so the previous winners and the rank-change arrows come from the archive.
 */
export default async function LeaderboardsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const metric = pick(searchParams.metric, leaderboardMetrics, 'points')
  const allTimeOnly = (allTimeOnlyMetrics as readonly string[]).includes(metric)
  const period = allTimeOnly ? 'all' : pick(searchParams.period, leaderboardPeriods, 'week')
  const language = searchParams.language?.slice(0, 40)
  const aspirants = !language && searchParams.scope === 'gsoc'
  const scope = language ? `language:${language}` : aspirants ? 'gsoc' : 'global'
  const scopeParam = aspirants ? 'gsoc' : undefined
  const cursor = searchParams.cursor

  const api = publicApi({ revalidate: 60, tags: ['leaderboard'] })
  let board
  try {
    board = await api.call('leaderboard', { params: { metric }, query: { period, scope, cursor, limit: 30 } })
  } catch (error) {
    if (error instanceof ApiError && (error.status === 400 || error.code === 'feature_disabled')) board = null
    else throw error
  }

  const [mine, archive] = await Promise.all([
    serverApi()
      .call('leaderboardMe', { params: { metric }, query: { period, scope } })
      .catch(() => null),
    board?.previousPeriodKey
      ? api.call('leaderboardArchive', { params: { metric }, query: { periodKey: board.previousPeriodKey, scope, limit: 3 } }).catch(() => null)
      : Promise.resolve(null),
  ])

  return (
    <>
      <Header />
      <main className="container mx-auto max-w-4xl space-y-6 px-4 py-10">
        <div>
          <h1 className="text-3xl font-bold">Leaderboards</h1>
          <p className="text-muted-foreground">
            {language ? `${language} developers` : aspirants ? 'GSoC aspirants (people with target organizations)' : 'Everyone on DevQuest'}, ranked by {METRIC_LABELS[metric].toLowerCase()}. Updated every 15 minutes.
          </p>
        </div>

        <nav className="flex flex-wrap gap-2" aria-label="Metric">
          {leaderboardMetrics.map((m) => (
            <Link
              key={m}
              href={href({ metric: m, period: (allTimeOnlyMetrics as readonly string[]).includes(m) ? undefined : period, language, scope: scopeParam })}
              className={cn('rounded-full border px-3 py-1 text-sm', m === metric ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
            >
              {METRIC_LABELS[m]}
            </Link>
          ))}
        </nav>
        {!allTimeOnly && (
          <nav className="flex flex-wrap gap-2" aria-label="Period">
            {leaderboardPeriods.map((p) => (
              <Link
                key={p}
                href={href({ metric, period: p, language, scope: scopeParam })}
                className={cn('rounded-md px-3 py-1 text-sm', p === period ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted')}
              >
                {PERIOD_LABELS[p]}
              </Link>
            ))}
          </nav>
        )}
        {!language && (
          <nav className="flex gap-2 text-sm" aria-label="Scope">
            <Link href={href({ metric, period })} className={cn('rounded-md px-3 py-1', !aspirants ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted')}>
              Everyone
            </Link>
            <Link href={href({ metric, period, scope: 'gsoc' })} className={cn('rounded-md px-3 py-1', aspirants ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted')}>
              GSoC aspirants
            </Link>
          </nav>
        )}
        {language && (
          <p className="text-sm">
            Showing {language} only. <Link className="underline" href={href({ metric, period })}>Show everyone</Link>
          </p>
        )}

        {mine?.me && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Your position</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-1">
                {mine.around.map((e) => (
                  <Row key={e.user.login} entry={e} metric={metric} highlight={e.user.login === mine.me?.user.login} />
                ))}
              </ol>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{PERIOD_LABELS[period]}</CardTitle>
            {board && <CardDescription>Period {board.periodKey}</CardDescription>}
          </CardHeader>
          <CardContent>
            {!board || board.items.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">No one is on this board yet.</p>
            ) : (
              <ol className="space-y-1">
                {board.items.map((e) => (
                  <Row key={e.user.login} entry={e} metric={metric} />
                ))}
              </ol>
            )}
            <div className="mt-4 flex justify-between text-sm">
              {cursor ? <Link className="underline" href={href({ metric, period, language, scope: scopeParam })}>Back to top</Link> : <span />}
              {board?.nextCursor && (
                <Link className="underline" href={href({ metric, period, language, scope: scopeParam, cursor: board.nextCursor })}>
                  Next 30
                </Link>
              )}
            </div>
          </CardContent>
        </Card>

        {archive && archive.items.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Last period&apos;s winners</CardTitle>
              <CardDescription>{board?.previousPeriodKey}, final standings</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="space-y-1">
                {archive.items.map((e) => (
                  <Row key={e.user.login} entry={e} metric={metric} />
                ))}
              </ol>
            </CardContent>
          </Card>
        )}
      </main>
    </>
  )
}
