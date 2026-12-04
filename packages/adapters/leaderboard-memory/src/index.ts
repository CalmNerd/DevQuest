import type { Leaderboard, LeaderboardEntry, LeaderboardKey } from "@devquest/ports"

const id = (k: LeaderboardKey) => `${k.metric}|${k.period}|${k.scope}`

/** Ranking rule shared by all adapters: value desc, then userId asc; ranks are 1-based and dense by position. */
export function rankRows(rows: { userId: string; value: number }[]): LeaderboardEntry[] {
  return [...rows]
    .sort((a, b) => b.value - a.value || a.userId.localeCompare(b.userId))
    .map((r, i) => ({ userId: r.userId, value: r.value, rank: i + 1 }))
}

export class MemoryLeaderboard implements Leaderboard {
  private readonly boards = new Map<string, LeaderboardEntry[]>()

  async replace(key: LeaderboardKey, rows: { userId: string; value: number }[]) {
    this.boards.set(id(key), rankRows(rows))
  }
  async range(key: LeaderboardKey, { offset, limit }: { offset: number; limit: number }) {
    return (this.boards.get(id(key)) ?? []).slice(offset, offset + limit)
  }
  async rankOf(key: LeaderboardKey, userId: string) {
    return (this.boards.get(id(key)) ?? []).find((e) => e.userId === userId) ?? null
  }
  async count(key: LeaderboardKey) {
    return (this.boards.get(id(key)) ?? []).length
  }
  async around(key: LeaderboardKey, userId: string, radius: number) {
    const board = this.boards.get(id(key)) ?? []
    const i = board.findIndex((e) => e.userId === userId)
    if (i < 0) return []
    return board.slice(Math.max(0, i - radius), i + radius + 1)
  }
}
