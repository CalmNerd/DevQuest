import { calculateCurrentLevel } from "./levels"
import type { AchievementInput } from "./achievements"

export type MetricOutcome = "a" | "b" | "tie"

export interface MetricComparison {
  category: string
  label: string
  a: { value: number; level: number }
  b: { value: number; level: number }
  winner: MetricOutcome
}

const METRICS: ReadonlyArray<{ category: string; label: string; valueOf: (p: AchievementInput) => number }> = [
  { category: "stars", label: "Total Stars", valueOf: (p) => p.stars },
  { category: "followers", label: "Followers", valueOf: (p) => p.followers },
  { category: "contributions", label: "Contributions", valueOf: (p) => p.contributions },
  { category: "repositories", label: "Repositories", valueOf: (p) => p.repositories },
  { category: "streak", label: "Longest Streak", valueOf: (p) => p.longestStreak },
  { category: "pull_requests", label: "Pull Requests", valueOf: (p) => p.pullRequests },
  { category: "issues", label: "Issues", valueOf: (p) => p.issues },
  { category: "reviews", label: "Code Reviews", valueOf: (p) => p.reviews },
  { category: "language_diversity", label: "Languages", valueOf: (p) => p.languages },
  { category: "account_age", label: "Account Age (years)", valueOf: (p) => p.accountAgeYears },
]

/** Levels decide; the raw value only breaks a tie, so 5000 vs 4999 stars doesn't read as a decisive win. */
function pickWinner(aValue: number, aLevel: number, bValue: number, bLevel: number): MetricOutcome {
  if (aLevel !== bLevel) return aLevel > bLevel ? "a" : "b"
  if (aValue !== bValue) return aValue > bValue ? "a" : "b"
  return "tie"
}

/** Head-to-head comparison of two snapshots (carried over from the old compare page). */
export function compareProfiles(a: AchievementInput & { points: number }, b: AchievementInput & { points: number }) {
  const metrics: MetricComparison[] = METRICS.map(({ category, label, valueOf }) => {
    const av = Math.max(0, valueOf(a) || 0)
    const bv = Math.max(0, valueOf(b) || 0)
    const al = calculateCurrentLevel(av, category)
    const bl = calculateCurrentLevel(bv, category)
    return { category, label, a: { value: av, level: al }, b: { value: bv, level: bl }, winner: pickWinner(av, al, bv, bl) }
  })
  const wins = {
    a: metrics.filter((m) => m.winner === "a").length,
    b: metrics.filter((m) => m.winner === "b").length,
    ties: metrics.filter((m) => m.winner === "tie").length,
  }
  return { metrics, wins, winner: pickWinner(a.points, wins.a, b.points, wins.b) }
}
