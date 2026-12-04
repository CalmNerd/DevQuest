import { calculateCurrentLevel, getAchievementDescription, getAchievementName, getPointsMultiplier, getProgressToNextLevel, getVisualTier } from "./levels"
import type { LedgerRow } from "./points"

/** The numbers achievements are judged on, all read from a profile snapshot. */
export interface AchievementInput {
  followers: number
  stars: number
  contributions: number
  languages: number
  repositories: number
  longestStreak: number
  accountAgeYears: number
  issues: number
  pullRequests: number
  reviews: number
}

/** Achievement code → the snapshot metric it levels on. Codes match the level-formula categories. */
const SOURCES: Record<string, (i: AchievementInput) => number> = {
  followers: (i) => i.followers,
  stars: (i) => i.stars,
  contributions: (i) => i.contributions,
  language_diversity: (i) => i.languages,
  repositories: (i) => i.repositories,
  streak: (i) => i.longestStreak,
  account_age: (i) => i.accountAgeYears,
  issues: (i) => i.issues,
  pull_requests: (i) => i.pullRequests,
  reviews: (i) => i.reviews,
}

export interface Achievement {
  code: string
  level: number
  name: string
  description: string
  tier: ReturnType<typeof getVisualTier>["tier"]
  rarity: ReturnType<typeof getVisualTier>["rarity"]
  value: number
}

export const ACHIEVEMENT_CODES = Object.keys(SOURCES)

/** Pure: which achievement levels a snapshot has reached. */
export function evaluateAchievements(input: AchievementInput): Achievement[] {
  return ACHIEVEMENT_CODES.flatMap((code) => {
    const value = Math.max(0, SOURCES[code](input) || 0)
    const level = calculateCurrentLevel(value, code)
    if (level < 1) return []
    const tier = getVisualTier(level)
    return [{ code, level, value, name: getAchievementName(code, level), description: getAchievementDescription(code, level), tier: tier.tier, rarity: tier.rarity }]
  })
}

export interface AchievementProgress extends Achievement {
  /** The value needed for the next level. */
  nextLevelAt: number
  /** 0–100 toward the next level. */
  progressPercent: number
}

/**
 * Every leveled achievement with progress toward its next level, locked ones (level 0)
 * included, like GitHub's badge list with the next tier to reach.
 */
export function achievementProgress(input: AchievementInput): AchievementProgress[] {
  return ACHIEVEMENT_CODES.map((code) => {
    const value = Math.max(0, SOURCES[code](input) || 0)
    const level = calculateCurrentLevel(value, code)
    const tier = getVisualTier(Math.max(1, level))
    const p = getProgressToNextLevel(value, code)
    return {
      code,
      level,
      value,
      name: getAchievementName(code, Math.max(1, level)),
      description: getAchievementDescription(code, Math.max(1, level)),
      tier: tier.tier,
      rarity: tier.rarity,
      nextLevelAt: p.nextRequirement,
      progressPercent: Math.round(p.progressPercentage),
    }
  })
}

/** Points for one achievement level: 10 × the level's multiplier. */
export function achievementLevelPoints(level: number): number {
  return Math.floor(10 * getPointsMultiplier(level))
}

/**
 * Ledger rows for achievement levels. One row per level reached, keyed `ach:<code>:<level>`,
 * so replaying a snapshot never double-counts and a level once earned keeps its points.
 */
export function achievementPoints(achievements: Achievement[], at: Date): LedgerRow[] {
  return achievements.flatMap((a) =>
    Array.from({ length: a.level }, (_, i) => ({
      source: "achievement" as const,
      amount: achievementLevelPoints(i + 1),
      ref: `ach:${a.code}:${i + 1}`,
      occurredAt: at,
    })),
  )
}

export function completedYearsSince(createdAt: string | null, now = new Date()): number {
  if (!createdAt) return 0
  const created = new Date(createdAt)
  if (Number.isNaN(created.getTime())) return 0
  const years = now.getUTCFullYear() - created.getUTCFullYear()
  const beforeAnniversary =
    now.getUTCMonth() < created.getUTCMonth() || (now.getUTCMonth() === created.getUTCMonth() && now.getUTCDate() < created.getUTCDate())
  return Math.max(0, beforeAnniversary ? years - 1 : years)
}

/**
 * One-off achievements unlocked by an event rather than a snapshot metric. They live only
 * in user_achievements, and their points are a single ledger row keyed by the code.
 */
export const EVENT_ACHIEVEMENTS: Record<string, { name: string; description: string; tier: Achievement["tier"]; rarity: Achievement["rarity"]; points: number }> = {
  gsoc_first_pr: {
    name: "First PR to a GSoC org",
    description: "Opened a pull request to a Google Summer of Code organization you are preparing for",
    tier: "gold",
    rarity: "rare",
    points: 50,
  },
  duel_first_win: {
    name: "First duel win",
    description: "Won a ranked duel",
    tier: "silver",
    rarity: "common",
    points: 20,
  },
}
