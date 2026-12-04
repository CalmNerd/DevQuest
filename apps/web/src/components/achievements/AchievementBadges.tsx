'use client'

import type { z } from 'zod'
import type { achievement as achievementSchema } from '@devquest/contracts'
import { Award, BookOpen, Calendar, CircleDot, Code, Eye, Flame, GitCommit, GitPullRequest, Lock, Star, Swords, Trophy, Users, type LucideIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type AchievementData = z.infer<typeof achievementSchema>

const ICONS: Record<string, LucideIcon> = {
  followers: Users,
  stars: Star,
  contributions: GitCommit,
  language_diversity: Code,
  repositories: BookOpen,
  streak: Flame,
  account_age: Calendar,
  issues: CircleDot,
  pull_requests: GitPullRequest,
  reviews: Eye,
  gsoc_first_pr: Award,
  duel_first_win: Swords,
}

/** Badge face per tier, like GitHub's bronze/silver/gold achievement rims. */
const TIERS: Record<string, { ring: string; face: string; icon: string; label: string }> = {
  bronze: { ring: 'from-amber-700 via-orange-400 to-amber-800', face: 'from-amber-900/90 to-orange-900/80', icon: 'text-orange-200', label: 'Bronze' },
  silver: { ring: 'from-slate-300 via-white to-slate-400', face: 'from-slate-600 to-slate-800', icon: 'text-slate-100', label: 'Silver' },
  gold: { ring: 'from-yellow-300 via-amber-200 to-yellow-500', face: 'from-yellow-700 to-amber-800', icon: 'text-yellow-100', label: 'Gold' },
  platinum: { ring: 'from-cyan-200 via-white to-teal-300', face: 'from-teal-700 to-cyan-900', icon: 'text-cyan-50', label: 'Platinum' },
  diamond: { ring: 'from-sky-300 via-indigo-200 to-violet-400', face: 'from-indigo-700 to-violet-900', icon: 'text-sky-100', label: 'Diamond' },
  legendary: { ring: 'from-fuchsia-400 via-amber-300 to-rose-500', face: 'from-fuchsia-800 to-rose-900', icon: 'text-amber-100', label: 'Legendary' },
}

const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${(n / 1000).toFixed(0)}K` : n.toLocaleString('en'))

/** One round badge: tier rim, icon, and the level as a GitHub-style "x5" tab. */
export function AchievementBadge({ a, size = 'md' }: { a: AchievementData; size?: 'sm' | 'md' | 'lg' }) {
  const locked = a.level === 0
  const tier = TIERS[a.tier] ?? TIERS.bronze
  const Icon = ICONS[a.code] ?? Trophy
  const box = size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-20 w-20' : 'h-14 w-14'
  const glyph = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-9 w-9' : 'h-6 w-6'
  return (
    <div className={cn('relative shrink-0', box)}>
      <div className={cn('absolute inset-0 rounded-full bg-gradient-to-br p-[3px] shadow-md', locked ? 'from-muted to-muted' : tier.ring)}>
        <div className={cn('flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br', locked ? 'from-muted to-muted/60' : tier.face)}>
          {locked ? <Lock className={cn(glyph, 'text-muted-foreground')} aria-hidden /> : <Icon className={cn(glyph, tier.icon)} aria-hidden />}
        </div>
      </div>
      {!locked && a.kind !== 'event' && a.level > 1 && (
        <span
          className={cn(
            'absolute -bottom-1 -right-1 rounded-full border-2 border-background bg-foreground px-1.5 font-bold leading-4 text-background tabular-nums',
            size === 'sm' ? 'text-[9px]' : 'text-[11px]',
          )}
        >
          x{a.level}
        </span>
      )}
    </div>
  )
}

function Details({ a }: { a: AchievementData }) {
  const tier = TIERS[a.tier] ?? TIERS.bronze
  return (
    <div className="max-w-[16rem] space-y-1">
      <div className="font-semibold">{a.level === 0 ? `Locked: ${a.name}` : a.name}</div>
      <div className="text-xs opacity-80">{a.description}</div>
      {a.kind !== 'event' && (
        <>
          <div className="text-xs">{a.level === 0 ? 'Not unlocked yet' : `Level ${a.level} · ${tier.label}`}</div>
          {typeof a.value === 'number' && typeof a.nextLevelAt === 'number' && (
            <>
              <div className="h-1.5 w-full overflow-hidden rounded bg-background/30">
                <div className="h-full bg-green-500" style={{ width: `${a.progressPercent ?? 0}%` }} />
              </div>
              <div className="text-xs tabular-nums">
                {fmt(a.value)} / {fmt(a.nextLevelAt)} to level {a.level + 1}
              </div>
            </>
          )}
        </>
      )}
      {a.unlockedAt && <div className="text-xs opacity-70">Unlocked {new Date(a.unlockedAt).toLocaleDateString('en')}</div>}
    </div>
  )
}

const order = (x: AchievementData, y: AchievementData) => y.level - x.level || x.name.localeCompare(y.name)

/**
 * A user's achievements as a badge wall, like GitHub's: unlocked badges first (highest level
 * first), then locked ones greyed out with what it takes to unlock them. Hover for progress.
 */
export function AchievementBadges({ achievements, showLocked = true, limit, size = 'md' }: { achievements: AchievementData[]; showLocked?: boolean; limit?: number; size?: 'sm' | 'md' | 'lg' }) {
  const unlocked = achievements.filter((a) => a.level > 0).sort(order)
  const locked = showLocked ? achievements.filter((a) => a.level === 0).sort(order) : []
  const shown = [...unlocked, ...locked].slice(0, limit ?? Infinity)
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">No achievements yet.</p>
  return (
    <TooltipProvider delayDuration={100}>
      <ul className={cn('flex flex-wrap', size === 'sm' ? 'gap-2' : 'gap-4')}>
        {shown.map((a) => (
          <li key={a.code}>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className={cn('flex flex-col items-center gap-1.5 rounded-md text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', size !== 'sm' && 'w-20')} aria-label={`${a.name}${a.level > 0 ? `, level ${a.level}` : ', locked'}`}>
                  <AchievementBadge a={a} size={size} />
                  {size !== 'sm' && <span className={cn('line-clamp-2 text-[11px] leading-tight', a.level === 0 && 'text-muted-foreground')}>{a.name}</span>}
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <Details a={a} />
              </TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
    </TooltipProvider>
  )
}
