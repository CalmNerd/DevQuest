import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ApiError } from '@devquest/api-client'
import { publicApi } from '@/lib/api/server'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Heatmap } from '@/components/profile/Heatmap'
import { ShareCards } from '@/components/profile/ShareCards'

export const revalidate = 300

type Props = { params: { login: string } }

async function load(login: string) {
  const api = publicApi({ revalidate: 300, tags: [`user:${login.toLowerCase()}`] })
  try {
    const to = new Date().toISOString().slice(0, 10)
    const fromDate = new Date()
    fromDate.setUTCFullYear(fromDate.getUTCFullYear() - 1)
    const from = fromDate.toISOString().slice(0, 10)
    const [user, contributions] = await Promise.all([api.call('user', { params: { login } }), api.call('userContributions', { params: { login }, query: { from, to } })])
    return { ...user, days: contributions.days, from, to }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null // not on DevQuest, or profiles are turned off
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
  const { profile, power, achievements, days, from, to } = data
  const stats = (profile.stats ?? {}) as Record<string, unknown>
  const num = (k: string) => (typeof stats[k] === 'number' ? (stats[k] as number) : 0)
  const unlocked = achievements.filter((a) => a.level > 0)

  return (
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
            {unlocked.length === 0 ? 'None unlocked yet' : `${unlocked.length} unlocked, highest level shown`}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {unlocked.map((a) => (
            <div key={a.code} className="rounded-md border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{a.name}</span>
                <Badge variant="outline">
                  {a.tier} · L{a.level}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">{a.description}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Share cards</CardTitle>
          <CardDescription>Add these to your GitHub README. They update hourly.</CardDescription>
        </CardHeader>
        <CardContent>
          <ShareCards login={profile.login} />
        </CardContent>
      </Card>

      {profile.syncedAt && <p className="text-xs text-muted-foreground">Synced {new Date(profile.syncedAt).toUTCString()}</p>}
    </main>
  )
}
