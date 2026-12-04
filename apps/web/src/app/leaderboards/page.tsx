import { LeaderboardClient, type BoardType, type Period } from './leaderboard-client'

export const dynamic = 'force-dynamic'

const TYPES: BoardType[] = ['points', 'stars', 'commits', 'streak', 'repos', 'followers', 'duels']
const PERIODS: Period[] = ['daily', 'weekly', 'monthly', 'yearly', 'overall']

/** Leaderboards, with the same look and boards as the original DevQuest leaderboard. */
export default function LeaderboardsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const type = TYPES.includes(searchParams.type as BoardType) ? (searchParams.type as BoardType) : 'commits'
  const period = PERIODS.includes(searchParams.period as Period) ? (searchParams.period as Period) : 'overall'
  return <LeaderboardClient initialType={type} initialPeriod={period} initialGsoc={searchParams.scope === 'gsoc'} />
}
