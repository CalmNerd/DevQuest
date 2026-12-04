export interface LeaderboardKey {
  metric: string // 'points', 'contributions', ...
  period: string // 'all', 'day:2026-12-03', 'week:2026-W49', 'month:2026-12', 'year:2026', 'rolling30'
  scope: string // 'global', 'country:IN', 'language:ts', ...
}

export interface LeaderboardEntry {
  userId: string
  value: number
  rank: number
}

export interface Leaderboard {
  /** Replace the board's contents (used by refresh jobs and the Redis mirror). */
  replace(key: LeaderboardKey, rows: { userId: string; value: number }[]): Promise<void>
  range(key: LeaderboardKey, opts: { offset: number; limit: number }): Promise<LeaderboardEntry[]>
  rankOf(key: LeaderboardKey, userId: string): Promise<LeaderboardEntry | null>
  around(key: LeaderboardKey, userId: string, radius: number): Promise<LeaderboardEntry[]>
  /** How many users are on the board. */
  count(key: LeaderboardKey): Promise<number>
}
