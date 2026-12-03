import { describe, expect, it } from "vitest"
import { achievementPoints, compareProfiles, completedYearsSince, evaluateAchievements, periodsEndingOn, powerProgress, previousPeriodKey, type AchievementInput } from "../src/index"

const zero: AchievementInput = { followers: 0, stars: 0, contributions: 0, languages: 0, repositories: 0, longestStreak: 0, accountAgeYears: 0, issues: 0, pullRequests: 0, reviews: 0 }

describe("achievements", () => {
  it("unlocks nothing for an empty profile", () => {
    expect(evaluateAchievements(zero)).toEqual([])
  })

  it("levels on snapshot metrics and pays one ledger row per level", () => {
    const a = evaluateAchievements({ ...zero, stars: 500, accountAgeYears: 3 })
    const stars = a.find((x) => x.code === "stars")!
    expect(stars.level).toBeGreaterThan(1)
    expect(a.find((x) => x.code === "account_age")!.level).toBe(3)
    const rows = achievementPoints(a, new Date("2026-01-01"))
    expect(rows.filter((r) => r.ref.startsWith("ach:stars:"))).toHaveLength(stars.level)
    expect(new Set(rows.map((r) => r.ref)).size).toBe(rows.length)
  })

  it("counts whole years only", () => {
    expect(completedYearsSince("2020-06-15T00:00:00Z", new Date("2026-06-14T00:00:00Z"))).toBe(5)
    expect(completedYearsSince("2020-06-15T00:00:00Z", new Date("2026-06-15T00:00:00Z"))).toBe(6)
  })
})

describe("power level", () => {
  it("matches the old formula", () => {
    expect(powerProgress(0).level).toBe(0)
    expect(powerProgress(100).level).toBe(1)
    expect(powerProgress(99).level).toBe(0)
  })
})

describe("compareProfiles", () => {
  it("decides by category wins, points break a draw", () => {
    const r = compareProfiles({ ...zero, stars: 1000, points: 1 }, { ...zero, points: 5 })
    expect(r.wins.a).toBe(1)
    expect(r.winner).toBe("a")
    expect(compareProfiles({ ...zero, points: 1 }, { ...zero, points: 5 }).winner).toBe("b")
  })
})

describe("period helpers", () => {
  it("finds the previous period", () => {
    expect(previousPeriodKey("week:2026-W01")).toBe("week:2025-W52")
    expect(previousPeriodKey("month:2026-03")).toBe("month:2026-02")
    expect(previousPeriodKey("all")).toBeNull()
  })
  it("lists periods ending on a day", () => {
    expect(periodsEndingOn("2026-12-31").sort()).toEqual(["day:2026-12-31", "month:2026-12", "year:2026"].sort())
    expect(periodsEndingOn("2026-12-06")).toEqual(["day:2026-12-06", "week:2026-W49"])
  })
})
