import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ApiError } from '@devquest/api-client'
import { serverApi } from '@/lib/api/server'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import Header from '@/components/layout/Header'
import { Heatmap } from '@/components/profile/Heatmap'
import { AchievementBadges } from '@/components/achievements/AchievementBadges'
import { GitHubAchievementsBadge } from '@/components/achievements/GitHubAchievementsBadge'
import { GameHistory } from '@/components/games/GameHistory'

export const dynamic = 'force-dynamic'

type Props = { params: { login: string } }

async function load(login: string) {
  // Anyone on GitHub can be viewed: the first view of a new login fetches and stores them.
  const api = serverApi({ revalidate: 300, tags: [`user:${login.toLowerCase()}`] })
  try {
    const to = new Date().toISOString().slice(0, 10)
    const fromDate = new Date()
    fromDate.setUTCFullYear(fromDate.getUTCFullYear() - 1)
    const from = fromDate.toISOString().slice(0, 10)
    // The profile first: it stores a new login, then the calendar reads what it stored.
    const user = await api.call('user', { params: { login } })
    const contributions = await api.call('userContributions', { params: { login }, query: { from, to } })
    return { ok: true as const, ...user, days: contributions.days, from, to }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null // no such GitHub user, or profiles are turned off
    if (error instanceof ApiError && (error.status === 429 || error.status >= 500)) return { ok: false as const, message: error.message }
    throw error
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const login = decodeURIComponent(params.login)
  return {
    title: `${login} on DevQuest`,
    openGraph: { images: [`/card/${encodeURIComponent(login)}/stats.png`] },
  }
}

/** Public profile built from the latest synced snapshot; no live GitHub calls. */
export default async function ProfilePage({ params }: Props) {
  const login = decodeURIComponent(params.login)
  const data = await load(login)
  if (!data) notFound()
  if (!data.ok) {
    return (
      <main className="container mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Can&apos;t load {login} right now</h1>
        <p className="mt-2 text-muted-foreground">{data.message}</p>
        <a className="mt-6 inline-block underline" href={`/api/v1/auth/github/start?return=${encodeURIComponent(`/u/${login}`)}`}>
          Sign in with GitHub
        </a>
      </main>
    )
  }
  const { profile, power, achievements, days, from, to } = data
  const stats = (profile.stats ?? {}) as Record<string, unknown>
  const num = (k: string) => (typeof stats[k] === 'number' ? (stats[k] as number) : 0)
  const unlocked = achievements.filter((a) => a.level > 0)
  const leveled = achievements.filter((a) => a.kind !== 'event')

  return (
    <>
    <Header />
    <main className="container mx-auto max-w-5xl space-y-6 px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar className="h-16 w-16">
            {profile.avatarUrl && <AvatarImage src={profile.avatarUrl} alt="" />}
            <AvatarFallback>{profile.login.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold">{profile.name ?? profile.login}</h1>
            <a className="text-sm text-muted-foreground hover:underline" href={`https://github.com/${profile.login}`} rel="noopener noreferrer" target="_blank">
              @{profile.login}
            </a>
            {typeof stats.bio === 'string' && <p className="mt-1 text-sm">{stats.bio}</p>}
          </div>
        </div>
        <Link className="text-sm underline" href={`/compare?a=${encodeURIComponent(profile.login)}`}>
          Compare with someone
        </Link>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Power level {power.level}</CardTitle>
          <CardDescription>
            {power.points.toLocaleString('en')} points. {power.pointsToNext.toLocaleString('en')} more to reach level {power.level + 1}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Progress value={power.progressPercent} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ['Contributions', num('totalContributions')],
          ['Current streak', num('currentStreak')],
          ['Longest streak', num('longestStreak')],
          ['Pull requests', num('pullRequests')],
          ['Reviews', num('reviews')],
          ['Stars', profile.stars],
          ['Followers', profile.followers],
          ['Public repos', profile.repos],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <CardContent className="py-4">
              <div className="text-2xl font-semibold tabular-nums">{(value as number).toLocaleString('en')}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Last 12 months</CardTitle>
        </CardHeader>
        <CardContent>
          <Heatmap days={days} from={from} to={to} />
        </CardContent>
      </Card>

      {profile.topLanguages.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Top languages</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {profile.topLanguages.slice(0, 8).map((l) => (
              <Badge key={l.name} variant="secondary">
                {l.name}
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Achievements</CardTitle>
          <CardDescription>
            {unlocked.length} of {achievements.length} unlocked. Each one levels up as the numbers grow; hover a badge to see the next level.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AchievementBadges achievements={achievements} />
          {leveled.length > 0 && (
            <p className="mt-4 text-xs text-muted-foreground">
              Highest: {[...unlocked].sort((a, b) => b.level - a.level)[0]?.name ?? 'none yet'}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">GitHub achievements</CardTitle>
          <CardDescription>The badges GitHub shows on {profile.login}&apos;s profile.</CardDescription>
        </CardHeader>
        <CardContent>
          <GitHubAchievementsBadge username={profile.login} showSearch={false} />
        </CardContent>
      </Card>

      <GameHistory login={profile.login} title="Games" />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Share cards</CardTitle>
          <CardDescription>Stats cards for a GitHub README, updated hourly.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link className="underline" href={`/cards?login=${encodeURIComponent(profile.login)}`}>
            Make cards for {profile.login}
          </Link>
        </CardContent>
      </Card>

      {profile.syncedAt && <p className="text-xs text-muted-foreground">Synced {new Date(profile.syncedAt).toUTCString()}</p>}
    </main>
    </>
  )
}
