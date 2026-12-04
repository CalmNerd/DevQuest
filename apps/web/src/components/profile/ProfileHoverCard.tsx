'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import type { z } from 'zod'
import type { routes } from '@devquest/contracts'
import { BookOpen, Calendar, ExternalLink, GitCommit, Github, MapPin, Star, Users, Zap } from 'lucide-react'
import { browserApi } from '@/lib/api/browser'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { AchievementBadges } from '@/components/achievements/AchievementBadges'
import type { ScrapedGitHubAchievement } from '@/types/github.types'
import { cn } from '@/lib/utils'

type UserView = z.infer<(typeof routes)['user']['response']>
type Loaded = { user: UserView; week: { date: string; count: number }[]; github: ScrapedGitHubAchievement[] }

// One fetch per login per page view, shared by every row that shows the same person.
const loaded = new Map<string, Promise<Loaded>>()

function load(login: string): Promise<Loaded> {
  const key = login.toLowerCase()
  if (!loaded.has(key)) {
    const to = new Date()
    const from = new Date(to.getTime() - 6 * 86_400_000)
    const day = (d: Date) => d.toISOString().slice(0, 10)
    const p = (async () => {
      const user = await browserApi.call('user', { params: { login } })
      const [days, github] = await Promise.all([
        browserApi.call('userContributions', { params: { login }, query: { from: day(from), to: day(to) } }).then((r) => r.days).catch(() => []),
        fetch(`/api/github-achievements/${encodeURIComponent(login)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((r) => (r?.data?.achievements ?? []) as ScrapedGitHubAchievement[])
          .catch(() => []),
      ])
      const counts = new Map(days.map((d) => [d.date, d.count]))
      const week = Array.from({ length: 7 }, (_, i) => {
        const date = day(new Date(from.getTime() + i * 86_400_000))
        return { date, count: counts.get(date) ?? 0 }
      })
      return { user, week, github }
    })()
    p.catch(() => loaded.delete(key))
    loaded.set(key, p)
  }
  return loaded.get(key)!
}

const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n))

function CardBody({ data }: { data: Loaded }) {
  const { user, week, github } = data
  const p = user.profile
  const stats = (p.stats ?? {}) as Record<string, unknown>
  const num = (k: string) => (typeof stats[k] === 'number' ? (stats[k] as number) : 0)
  const str = (k: string) => (typeof stats[k] === 'string' ? (stats[k] as string) : null)
  const max = Math.max(1, ...week.map((d) => d.count))
  const shade = (c: number) => {
    const level = c === 0 ? 0 : Math.min(4, Math.ceil((c / max) * 4))
    return ['bg-gray-100 dark:bg-gray-800', 'bg-green-200 dark:bg-green-900', 'bg-green-300 dark:bg-green-700', 'bg-green-400 dark:bg-green-600', 'bg-green-500'][level]
  }
  const joined = str('createdAt')

  return (
    <>
      <div className="h-16 bg-gradient-to-br from-primary/20 via-accent/10 to-secondary/20" />
      <div className="relative px-5 pb-5">
        <div className="-mt-10 mb-3 flex items-end justify-between">
          <Avatar className="h-20 w-20 border-4 border-card ring-2 ring-primary/20">
            {p.avatarUrl && <AvatarImage src={p.avatarUrl} alt="" />}
            <AvatarFallback className="text-xl">{p.login[0]?.toUpperCase()}</AvatarFallback>
          </Avatar>
          <Badge className="mb-1 gap-1 bg-gradient-to-r from-purple-500 to-pink-500 text-white">
            <Zap className="h-3 w-3" aria-hidden />
            Level {user.power.level}
          </Badge>
        </div>
        <h3 className="text-lg font-bold leading-tight">{p.name ?? p.login}</h3>
        <p className="text-sm text-muted-foreground">@{p.login}</p>
        {str('bio') && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{str('bio')}</p>}

        <div className="mt-4 space-y-3">
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Achievements</p>
            <AchievementBadges achievements={user.achievements} showLocked={false} limit={6} size="sm" />
          </div>
          {github.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">GitHub achievements</p>
              <div className="flex flex-wrap gap-1">
                {github.slice(0, 6).map((a, i) => (
                  <div key={`${a.slug}-${i}`} className="relative" title={`${a.name}${a.tier ? ` (${a.tier})` : ''}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.image} alt={a.name} className="h-7 w-7 rounded-full border border-border/50" loading="lazy" />
                    {a.tier && <span className="absolute -right-1 -top-1 rounded-full bg-yellow-400 px-1 text-[8px] font-bold leading-3 text-black">{a.tier}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <Separator className="my-4" />

        <div className="grid grid-cols-2 gap-2">
          {[
            [Star, 'Stars', p.stars, 'text-yellow-500'],
            [Users, 'Followers', p.followers, 'text-pink-500'],
            [BookOpen, 'Repos', p.repos, 'text-blue-500'],
            [GitCommit, 'Contributions', num('totalContributions'), 'text-green-500'],
          ].map(([Icon, label, value, color]) => {
            const I = Icon as typeof Star
            return (
              <div key={label as string} className="rounded-lg bg-muted/50 p-2 text-center">
                <div className={cn('flex items-center justify-center gap-1', color as string)}>
                  <I className="h-4 w-4" aria-hidden />
                  <span className="font-bold tabular-nums">{fmt(value as number)}</span>
                </div>
                <p className="text-xs text-muted-foreground">{label as string}</p>
              </div>
            )
          })}
        </div>

        <div className="mt-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Last 7 days</p>
          <div className="flex justify-center gap-1">
            {week.map((d) => (
              <div key={d.date} className={cn('h-3 w-3 rounded-sm border border-border/20', shade(d.count))} title={`${d.date}: ${d.count} contributions`} />
            ))}
          </div>
          <p className="mt-1 text-center text-xs text-muted-foreground">{week.reduce((n, d) => n + d.count, 0)} contributions this week</p>
        </div>

        {p.topLanguages.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Top languages</p>
            <div className="flex flex-wrap gap-1">
              {p.topLanguages.slice(0, 3).map((l) => (
                <Badge key={l.name} variant="outline" className="text-xs">
                  {l.name}
                </Badge>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 space-y-1 text-xs text-muted-foreground">
          {str('location') && (
            <div className="flex items-center gap-2">
              <MapPin className="h-3 w-3" aria-hidden />
              {str('location')}
            </div>
          )}
          {joined && (
            <div className="flex items-center gap-2">
              <Calendar className="h-3 w-3" aria-hidden />
              Joined {new Date(joined).toLocaleDateString('en', { month: 'short', year: 'numeric' })}
            </div>
          )}
        </div>

        <Separator className="my-4" />
        <div className="flex gap-2">
          <Button size="sm" className="flex-1 gap-2" asChild>
            <Link href={`/u/${encodeURIComponent(p.login)}`}>
              <ExternalLink className="h-4 w-4" aria-hidden />
              View full profile
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <a href={`https://github.com/${p.login}`} target="_blank" rel="noopener noreferrer" aria-label="Open on GitHub">
              <Github className="h-4 w-4" />
            </a>
          </Button>
        </div>
      </div>
    </>
  )
}

/**
 * The profile card shown when hovering (or tapping) a user on the leaderboard: power level,
 * achievement badges, GitHub achievements, stats, the last 7 days and languages.
 */
export function ProfileHoverCard({ login, children, className }: { login: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => () => clearTimeout(timer.current), [])

  const show = (delay: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setOpen(true)
      if (!data)
        load(login)
          .then(setData)
          .catch(() => setFailed(true))
    }, delay)
  }
  const hide = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(false), 150)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          className={cn('cursor-pointer', className)}
          onMouseEnter={() => show(350)}
          onMouseLeave={hide}
          onFocus={() => show(0)}
          onBlur={hide}
          onClick={() => show(0)}
          tabIndex={0}
          role="button"
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          {children}
        </div>
      </PopoverAnchor>
      <PopoverContent
        className="max-h-[80vh] w-80 overflow-y-auto border-2 border-primary/20 bg-card/95 p-0 shadow-2xl shadow-primary/10 backdrop-blur-md"
        side="right"
        align="start"
        collisionPadding={16}
        onMouseEnter={() => clearTimeout(timer.current)}
        onMouseLeave={hide}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {data ? (
          <CardBody data={data} />
        ) : failed ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Couldn&apos;t load this profile.</p>
        ) : (
          <div className="p-6 text-center">
            <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-sm text-muted-foreground">Loading profile…</p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
