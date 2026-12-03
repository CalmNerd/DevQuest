import Link from 'next/link'
import { ApiError } from '@devquest/api-client'
import { serverApi } from '@/lib/api/server'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { RefreshButton, SignOutButton } from './actions'

export const dynamic = 'force-dynamic'

function when(iso: string | null) {
  return iso ? new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC' : 'never'
}

/**
 * Private dashboard on the new stack (phase 1): sign in with the GitHub App, then the
 * worker syncs the profile and contribution history. Everything comes from the API.
 */
export default async function MePage() {
  const api = serverApi()
  let me
  try {
    me = (await api.call('me')).user
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.code === 'needs_reauth')) {
      return (
        <main className="container mx-auto max-w-xl px-4 py-16">
          <Card>
            <CardHeader>
              <CardTitle>Sign in to DevQuest</CardTitle>
              <CardDescription>We read your public GitHub activity with read-only permissions. You can revoke access at any time.</CardDescription>
            </CardHeader>
            <CardContent>
              <a className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground" href="/api/v1/auth/github/start?return=/me">
                Sign in with GitHub
              </a>
            </CardContent>
          </Card>
        </main>
      )
    }
    throw error
  }

  const { profile } = await api.call('user', { params: { login: me.login } })
  const stats = (profile.stats ?? {}) as Record<string, number>

  return (
    <main className="container mx-auto max-w-3xl space-y-6 px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar className="h-14 w-14">
            {me.avatarUrl && <AvatarImage src={me.avatarUrl} alt="" />}
            <AvatarFallback>{me.login.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold">{me.name ?? me.login}</h1>
            <p className="truncate text-sm text-muted-foreground">@{me.login}</p>
          </div>
          {me.role === 'admin' && <Badge variant="secondary">admin</Badge>}
        </div>
        <div className="flex gap-2">
          <RefreshButton />
          <SignOutButton />
        </div>
      </div>

      {me.githubStatus === 'needs_reauth' && (
        <Card className="border-destructive">
          <CardContent className="py-4 text-sm">
            GitHub access expired. <Link className="underline" href="/api/v1/auth/github/start?return=/me">Sign in again</Link> to keep your stats up to date.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sync</CardTitle>
          <CardDescription>
            Last full sync {when(me.sync.lastFullSync)}. Last update {when(me.sync.lastIncremental)}.
            {me.sync.error && <span className="text-destructive"> Last error: {me.sync.error}.</span>}
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ['Contributions', stats.totalContributions],
          ['Current streak', stats.currentStreak],
          ['Stars', profile.stars],
          ['Followers', profile.followers],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <CardContent className="py-4">
              <div className="text-2xl font-semibold tabular-nums">{(value as number | undefined)?.toLocaleString('en') ?? '–'}</div>
              <div className="text-xs text-muted-foreground">{label}</div>
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  )
}
