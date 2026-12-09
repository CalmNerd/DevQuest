'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import type { z } from 'zod'
import type { leaderboardMetrics, routes } from '@devquest/contracts'
import { ApiError } from '@devquest/api-client'
import { Award, BookOpen, Calendar, ChevronRight, Crown, ExternalLink, Flame, GitCommit, MapPin, Medal, RefreshCw, Star, Swords, Trophy, Users, Zap } from 'lucide-react'
import { browserApi } from '@/lib/api/browser'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ProfileHoverCard } from '@/components/profile/ProfileHoverCard'
import Header from '@/components/layout/Header'
import { formatLeaderboardDateOnly, formatSessionDateNoTz } from '@/lib/date-formatter'
import { Globe } from '@/components/ui/globe'

export type BoardType = 'points' | 'stars' | 'commits' | 'streak' | 'repos' | 'followers' | 'duels'
export type Period = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'overall'

type Board = z.infer<(typeof routes)['leaderboard']['response']>
type Entry = Board['items'][number]
type Metric = (typeof leaderboardMetrics)[number]

const leaderboardTypes: { key: BoardType; metric: Metric; label: string; icon: typeof Zap; description: string }[] = [
  { key: 'points', metric: 'points', label: 'Power Level', icon: Zap, description: 'Overall developer power level' },
  { key: 'stars', metric: 'stars', label: 'Stars', icon: Star, description: 'Total repository stars' },
  { key: 'commits', metric: 'contributions', label: 'Commits', icon: GitCommit, description: 'Total commits made' },
  { key: 'streak', metric: 'streak', label: 'Streak', icon: Flame, description: 'Longest contribution streak' },
  { key: 'repos', metric: 'repos', label: 'Repositories', icon: BookOpen, description: 'Total repositories' },
  { key: 'followers', metric: 'followers', label: 'Followers', icon: Users, description: 'GitHub followers' },
  { key: 'duels', metric: 'game_rating', label: 'Duel rating', icon: Swords, description: 'Ranked duel rating' },
]

/** What a period board measures, shown under each value ("Stars gained", "Streak in period"). */
const periodNoun: Record<BoardType, string> = {
  points: 'earned',
  stars: 'gained',
  commits: 'made',
  streak: 'in period',
  repos: 'gained',
  followers: 'gained',
  duels: '',
}

const timePeriods: { key: Period; label: string; api: 'day' | 'week' | 'month' | 'year' | 'all' }[] = [
  { key: 'daily', label: 'Daily', api: 'day' },
  { key: 'weekly', label: 'Weekly', api: 'week' },
  { key: 'monthly', label: 'Monthly', api: 'month' },
  { key: 'yearly', label: 'Yearly', api: 'year' },
  { key: 'overall', label: 'Overall', api: 'all' },
]

/** Start and end (exclusive) of a period key like day:2026-12-04, week:2026-W49, month:2026-12, year:2026. */
function sessionRange(periodKey: string): { start: Date; end: Date } | null {
  const [kind, v] = periodKey.split(':')
  if (!v) return null
  if (kind === 'day') {
    const start = new Date(`${v}T00:00:00Z`)
    return { start, end: new Date(start.getTime() + 86_400_000) }
  }
  if (kind === 'month') {
    const [y, m] = v.split('-').map(Number)
    return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 1)) }
  }
  if (kind === 'year') return { start: new Date(Date.UTC(+v, 0, 1)), end: new Date(Date.UTC(+v + 1, 0, 1)) }
  if (kind === 'week') {
    const [y, w] = v.split('-W').map(Number)
    const jan4 = new Date(Date.UTC(y, 0, 4))
    const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86_400_000 + (w - 1) * 7 * 86_400_000)
    return { start: monday, end: new Date(monday.getTime() + 7 * 86_400_000) }
  }
  return null
}

const getRankIcon = (rank: number) => {
  switch (rank) {
    case 1:
      return <Crown className="h-5 w-5 text-yellow-200" />
    case 2:
      return <Medal className="h-5 w-5 text-gray-200" />
    case 3:
      return <Award className="h-5 w-5 text-amber-200" />
    default:
      return <div className="flex h-5 w-5 items-center justify-center text-sm font-bold">{rank}</div>
  }
}

const formatNumber = (num?: number) => {
  if (!num) return '0'
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`
  return num.toString()
}

const formatDate = (dateString?: string | null) => (dateString ? formatLeaderboardDateOnly(dateString) : 'Unknown')

function getSessionTimeRemaining(end: Date) {
  const diff = end.getTime() - Date.now()
  if (diff <= 0) return 'Session ended'
  const days = Math.floor(diff / 86_400_000)
  const hours = Math.floor((diff % 86_400_000) / 3_600_000)
  const minutes = Math.floor((diff % 3_600_000) / 60_000)
  if (days > 0) return `${days}d ${hours}h remaining`
  if (hours > 0) return `${hours}h ${minutes}m remaining`
  return `${minutes}m remaining`
}

/**
 * The leaderboard as the original DevQuest showed it: a board picker, period tabs
 * (daily, weekly, monthly, yearly, overall) for every board but duels, a session banner, the top-3 podium and the full list. Hover anyone for their card.
 */
export function LeaderboardClient({ initialType, initialPeriod, initialGsoc }: { initialType: BoardType; initialPeriod: Period; initialGsoc: boolean }) {
  const router = useRouter()
  const [selectedLeaderboardType, setSelectedLeaderboardType] = useState<BoardType>(initialType)
  const [timeFilter, setTimeFilter] = useState<Period>(initialPeriod)
  const [gsoc, setGsoc] = useState(initialGsoc)
  const [board, setBoard] = useState<Board | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef(0)

  const info = leaderboardTypes.find((t) => t.key === selectedLeaderboardType)!
  // Every board has daily, weekly, monthly, yearly and overall views, except the duel rating.
  const hasPeriods = selectedLeaderboardType !== 'duels'
  const periodInfo = timePeriods.find((p) => p.key === timeFilter)!
  const period = hasPeriods ? periodInfo.api : 'all'
  const isPeriodBoard = hasPeriods && timeFilter !== 'overall'
  const scope = gsoc ? 'gsoc' : 'global'

  const fetchBoard = useCallback(
    async (cursor?: string) => {
      const id = ++request.current
      try {
        const data = await browserApi.call('leaderboard', { params: { metric: info.metric }, query: { period, scope, cursor, limit: 30 } })
        if (id !== request.current) return
        setError(null)
        setBoard((prev) => (cursor && prev ? { ...data, items: [...prev.items, ...data.items] } : data))
      } catch (e) {
        if (id !== request.current) return
        setError(e instanceof ApiError && e.code === 'feature_disabled' ? 'Leaderboards are not turned on yet.' : e instanceof Error ? e.message : 'Could not load the leaderboard')
        if (!cursor) setBoard(null)
      }
    },
    [info.metric, period, scope],
  )

  const fetchCurrentLeaderboard = useCallback(async () => {
    setLoading(true)
    setRefreshing(true)
    await fetchBoard()
    setLoading(false)
    setRefreshing(false)
  }, [fetchBoard])

  useEffect(() => {
    setBoard(null)
    void fetchCurrentLeaderboard()
    const q = new URLSearchParams({ type: selectedLeaderboardType })
    if (selectedLeaderboardType !== 'duels' && timeFilter !== 'overall') q.set('period', timeFilter)
    if (gsoc) q.set('scope', 'gsoc')
    router.replace(`/leaderboards?${q}`, { scroll: false })
  }, [fetchCurrentLeaderboard, selectedLeaderboardType, timeFilter, gsoc, router])

  const handleLoadMore = async () => {
    if (!board?.nextCursor) return
    setLoadingMore(true)
    await fetchBoard(board.nextCursor)
    setLoadingMore(false)
  }

  // Period boards rank what was earned or gained in that period, so they show the amount
  // (+120 stars, 450 points) rather than a total; the overall power board shows the level the
  // API computed for this user, the same one their profile and hover card show.
  const display = ({ value, power }: Entry) =>
    selectedLeaderboardType === 'duels'
      ? String(value)
      : selectedLeaderboardType === 'points'
        ? isPeriodBoard
          ? `${formatNumber(value)} pts`
          : `Level ${power.level}`
        : isPeriodBoard && ['stars', 'repos', 'followers'].includes(selectedLeaderboardType)
          ? `+${formatNumber(value)}`
          : formatNumber(value)
  const valueLabel = !isPeriodBoard ? info.label : selectedLeaderboardType === 'points' ? 'Points earned' : `${info.label} ${periodNoun[selectedLeaderboardType]}`
  const session = board && isPeriodBoard ? sessionRange(board.periodKey) : null
  const entries: Entry[] = board?.items ?? []

  return (
    <div className="min-h-screen bg-gradient-to-b from-transparent via-background to-background">
      <Header />
      <div className="relative container mx-auto bg-gradient-to-b from-transparent to-background px-4 py-6">
        <Globe className="-top-10 -z-20" />
        <div className="flex flex-col gap-6 pt-16">
          <div className="flex flex-col items-center justify-between gap-4">
            <h1 className="bg-gradient-to-b from-foreground via-foreground to-background bg-clip-text text-5xl font-bold text-transparent sm:text-7xl">Leaderboards</h1>
            <p className="text-center text-lg text-muted-foreground">
              <span className="font-semibold text-[#22E26F]">Compete</span> with developers
              <span className="font-semibold text-[#FF6B35]"> worldwide</span> and
              <span className="font-semibold text-[#8B5CF6]"> climb</span> the ranks
            </p>
          </div>

          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Select value={selectedLeaderboardType} onValueChange={(v) => setSelectedLeaderboardType(v as BoardType)}>
                <SelectTrigger className="w-48" aria-label="Leaderboard">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {leaderboardTypes.map((type) => (
                    <SelectItem key={type.key} value={type.key}>
                      <div className="flex items-center gap-2">
                        <type.icon className="h-4 w-4" />
                        {type.label}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={scope} onValueChange={(v) => setGsoc(v === 'gsoc')}>
                <SelectTrigger className="w-44" aria-label="Who">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="global">All developers</SelectItem>
                  <SelectItem value="gsoc">GSoC aspirants</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={fetchCurrentLeaderboard} disabled={refreshing} className="gap-2 bg-transparent">
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              {hasPeriods && (
                <Tabs value={timeFilter} onValueChange={(v) => setTimeFilter(v as Period)}>
                  <TabsList className="grid w-full grid-cols-5">
                    {timePeriods.map((p) => (
                      <TabsTrigger key={p.key} value={p.key} className="text-xs">
                        {p.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="container mx-auto bg-background px-4 py-8">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
          <div className="space-y-4">
            {loading && !board ? (
              <div className="flex items-center justify-center py-12">
                <RefreshCw className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : entries.length > 0 && board ? (
              <>
                {session && (
                  <Card className="mb-6 border-2 border-purple-400/30 bg-gradient-to-r from-purple-500/10 via-pink-500/10 to-blue-500/10 shadow-2xl shadow-purple-500/20 backdrop-blur-sm">
                    <CardContent className="relative flex items-center gap-6 p-6">
                      <div className="hidden w-1/3 flex-1 items-center justify-center sm:flex">
                        <div className="relative">
                          <Trophy className="size-20 animate-pulse text-yellow-400 drop-shadow-2xl" />
                          <div className="absolute inset-0 size-20 animate-pulse rounded-full bg-yellow-400/20 blur-xl" />
                        </div>
                      </div>
                      <div className="flex flex-col gap-3 sm:w-2/3">
                        <span className="bg-gradient-to-r from-purple-400 via-pink-400 to-blue-400 bg-clip-text text-3xl font-bold text-transparent">
                          {timePeriods.find((p) => p.key === timeFilter)!.label} Session
                        </span>
                        <div className="grid grid-cols-1 gap-4 text-sm">
                          <div className="flex w-full flex-wrap gap-6">
                            <div>
                              <span className="text-muted-foreground">Started: </span>
                              <span className="font-semibold text-blue-400">{formatSessionDateNoTz(session.start.toISOString())}</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground">Ends: </span>
                              <span className="font-semibold text-pink-400">{formatSessionDateNoTz(session.end.toISOString())}</span>
                            </div>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Time remaining: </span>
                            <span className="rounded-md bg-green-400/10 px-2 py-1 font-bold text-green-400">{getSessionTimeRemaining(session.end)}</span>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                <Card className="mb-8 border-0 bg-gradient-to-br from-card/50 to-card/30 shadow-2xl backdrop-blur-sm">
                  <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-2xl font-bold">
                      <Trophy className="h-6 w-6 text-yellow-400 drop-shadow-lg" />
                      <span className="bg-gradient-to-r from-yellow-400 via-yellow-500 to-orange-500 bg-clip-text text-transparent">Top Performers</span>
                      <span className="text-muted-foreground">
                        - {info.label}
                        {hasPeriods && ` (${periodInfo.label})`}
                      </span>
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">Last updated: {formatDate(board.updatedAt)}</p>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-6 py-8 md:grid-cols-3">
                      {entries.slice(0, 3).map((entry, index) => (
                        <motion.div
                          key={entry.user.login}
                          initial={{ opacity: 0, y: 30, scale: 0.9 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{ delay: index * 0.15, type: 'spring', stiffness: 100 }}
                          whileHover={{ scale: 1.05, y: -5 }}
                          className={`relative transform rounded-2xl p-8 text-center transition-all duration-300 ${
                            index === 0
                              ? 'border-2 border-yellow-400/40 bg-gradient-to-br from-yellow-400/20 via-yellow-500/15 to-orange-500/20 shadow-2xl shadow-yellow-500/20'
                              : index === 1
                                ? 'border-2 border-gray-400/40 bg-gradient-to-br from-gray-400/20 via-gray-500/15 to-slate-500/20 shadow-2xl shadow-gray-500/20'
                                : 'border-2 border-amber-600/40 bg-gradient-to-br from-amber-600/20 via-orange-500/15 to-red-500/20 shadow-2xl shadow-amber-500/20'
                          } backdrop-blur-sm`}
                          style={{ transform: index === 0 ? 'translateY(-10px)' : index === 1 ? 'translateY(-5px)' : 'translateY(0px)' }}
                        >
                          <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                            <div
                              className={`relative rounded-full px-4 py-2 text-sm font-bold shadow-lg ${
                                index === 0
                                  ? 'border-2 border-yellow-300 bg-gradient-to-r from-yellow-400 to-yellow-600 text-black'
                                  : index === 1
                                    ? 'border-2 border-gray-300 bg-gradient-to-r from-gray-400 to-gray-600 text-white'
                                    : 'border-2 border-amber-400 bg-gradient-to-r from-amber-600 to-orange-600 text-white'
                              }`}
                            >
                              <div className="absolute inset-0 rounded-full bg-gradient-to-r from-white/20 to-transparent" />
                              <span className="relative flex items-center gap-1">
                                {getRankIcon(entry.rank)}#{entry.rank}
                              </span>
                            </div>
                          </div>

                          <ProfileHoverCard login={entry.user.login}>
                            <div
                              className={`mx-auto mb-6 h-20 w-20 rounded-full border-4 shadow-2xl ${
                                index === 0 ? 'border-yellow-400/60 shadow-yellow-500/30' : index === 1 ? 'border-gray-400/60 shadow-gray-500/30' : 'border-amber-600/60 shadow-amber-500/30'
                              }`}
                            >
                              <Avatar className="h-full w-full">
                                <AvatarImage src={entry.user.avatarUrl || '/placeholder.svg'} alt={entry.user.login} />
                                <AvatarFallback className="text-lg font-bold">{entry.user.login[0].toUpperCase()}</AvatarFallback>
                              </Avatar>
                            </div>
                            <h3 className="mb-2 text-lg font-bold transition-colors hover:text-primary">{entry.user.name || entry.user.login}</h3>
                            <p className="mb-3 text-sm text-muted-foreground">@{entry.user.login}</p>
                            <div
                              className={`mb-2 bg-clip-text text-3xl font-bold text-transparent ${
                                index === 0 ? 'bg-gradient-to-r from-yellow-400 to-yellow-600' : index === 1 ? 'bg-gradient-to-r from-gray-400 to-gray-600' : 'bg-gradient-to-r from-amber-600 to-orange-600'
                              }`}
                            >
                              {display(entry)}
                            </div>
                            <div className="text-sm font-medium text-muted-foreground">{valueLabel}</div>
                            {entry.user.bio && <p className="mt-3 line-clamp-2 rounded-lg text-xs text-muted-foreground">{entry.user.bio}</p>}
                            {entry.user.location && (
                              <div className="mt-2 flex items-center justify-center gap-1 rounded-lg text-xs text-muted-foreground">
                                <MapPin className="h-3 w-3" />
                                {entry.user.location}
                              </div>
                            )}
                          </ProfileHoverCard>
                        </motion.div>
                      ))}
                    </div>

                    <Card className="border-none px-0">
                      <CardContent className="px-0">
                        <div className="space-y-2">
                          <AnimatePresence>
                            {entries.map((entry, index) => (
                              <motion.div
                                key={entry.user.login}
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 20 }}
                                transition={{ delay: Math.min(index, 30) * 0.02 }}
                                className={`flex items-center gap-4 rounded-lg p-4 transition-all hover:bg-muted/50 ${entry.rank <= 3 ? 'bg-primary/5' : ''}`}
                              >
                                <div className="flex w-12 items-center justify-center">
                                  {entry.rank <= 3 ? getRankIcon(entry.rank) : <span className="text-sm font-medium text-muted-foreground">#{entry.rank}</span>}
                                </div>

                                <ProfileHoverCard login={entry.user.login} className="flex min-w-0 flex-1 items-center gap-4">
                                  <Avatar className="h-12 w-12 border border-border">
                                    <AvatarImage src={entry.user.avatarUrl || '/placeholder.svg'} alt={entry.user.login} />
                                    <AvatarFallback>{entry.user.login[0].toUpperCase()}</AvatarFallback>
                                  </Avatar>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate font-medium hover:text-primary">{entry.user.name || entry.user.login}</div>
                                    <div className="text-sm text-muted-foreground">@{entry.user.login}</div>
                                    <div className="mt-1 hidden flex-wrap items-center gap-3 text-xs text-muted-foreground md:flex">
                                      {entry.user.followers !== undefined && (
                                        <div className="flex items-center gap-1">
                                          <Users className="h-3 w-3" />
                                          {formatNumber(entry.user.followers)} followers
                                        </div>
                                      )}
                                      {entry.user.publicRepos !== undefined && (
                                        <div className="flex items-center gap-1">
                                          <BookOpen className="h-3 w-3" />
                                          {formatNumber(entry.user.publicRepos)} repos
                                        </div>
                                      )}
                                      {entry.user.location && (
                                        <div className="flex items-center gap-1">
                                          <MapPin className="h-3 w-3" />
                                          {entry.user.location}
                                        </div>
                                      )}
                                      {entry.user.createdAt && (
                                        <div className="flex items-center gap-1">
                                          <Calendar className="h-3 w-3" />
                                          Joined {formatDate(entry.user.createdAt)}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </ProfileHoverCard>

                                <div className="text-right">
                                  <div
                                    className={`text-xl font-bold ${
                                      entry.rank <= 3
                                        ? entry.rank === 1
                                          ? 'bg-gradient-to-r from-yellow-400 to-yellow-600 bg-clip-text text-transparent'
                                          : entry.rank === 2
                                            ? 'bg-gradient-to-r from-gray-400 to-gray-600 bg-clip-text text-transparent'
                                            : 'bg-gradient-to-r from-amber-600 to-orange-600 bg-clip-text text-transparent'
                                        : entry.rank <= 10
                                          ? 'text-blue-400'
                                          : entry.rank <= 50
                                            ? 'text-green-400'
                                            : 'text-muted-foreground'
                                    }`}
                                  >
                                    {display(entry)}
                                  </div>
                                  <div className="text-sm font-medium text-muted-foreground">{valueLabel}</div>
                                </div>

                                <div className="flex items-center gap-2">
                                  {entry.rank <= 10 && <Flame className="h-4 w-4 text-orange-400" />}
                                  <a href={`https://github.com/${entry.user.login}`} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-primary" aria-label={`${entry.user.login} on GitHub`}>
                                    <ExternalLink className="h-4 w-4" />
                                  </a>
                                </div>
                              </motion.div>
                            ))}
                          </AnimatePresence>
                        </div>

                        {board.nextCursor && (
                          <div className="mt-6 flex justify-center">
                            <Button variant="outline" onClick={handleLoadMore} disabled={loadingMore} className="gap-2">
                              {loadingMore ? (
                                <>
                                  <RefreshCw className="h-4 w-4 animate-spin" />
                                  Loading...
                                </>
                              ) : (
                                <>
                                  Load More
                                  <ChevronRight className="h-4 w-4" />
                                </>
                              )}
                            </Button>
                          </div>
                        )}

                        <div className="mt-4 text-center text-sm text-muted-foreground">
                          Showing {entries.length} of {board.total} developers
                        </div>
                      </CardContent>
                    </Card>
                  </CardContent>
                </Card>
              </>
            ) : (
              <Card>
                <CardContent className="py-12 text-center">
                  <Trophy className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
                  <p className="text-muted-foreground">{error ?? (isPeriodBoard ? `Nobody is on the ${periodInfo.label.toLowerCase()} ${info.label.toLowerCase()} board yet.` : 'No leaderboard data available.')}</p>
                  <p className="text-sm text-muted-foreground">Search for some profiles to populate the rankings!</p>
                  <Button className="mt-4" onClick={() => (window.location.href = '/')}>
                    Explore Profiles
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </motion.div>
      </div>
    </div>
  )
}
