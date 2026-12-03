import { describe, expect, it } from "vitest"
import { calculateCurrentLevel, computeStreaks, contributionPoints, DAILY_CONTRIBUTION_CAP, periodKey, periodRange } from "../src/index"

describe("computeStreaks", () => {
  const days = (list: [string, number][]) => list.map(([date, count]) => ({ date, count }))

  it("counts a current streak ending today or yesterday", () => {
    const d = days([["2026-12-01", 1], ["2026-12-02", 3], ["2026-12-03", 0]])
    expect(computeStreaks(d, "2026-12-03")).toEqual({ current: 2, longest: 2 })
    expect(computeStreaks(d, "2026-12-05").current).toBe(0)
  })

  it("finds the longest run", () => {
    const d = days([["2026-01-01", 1], ["2026-01-02", 1], ["2026-01-03", 1], ["2026-02-01", 1]])
    expect(computeStreaks(d, "2026-02-01")).toEqual({ current: 1, longest: 3 })
  })
})

describe("contributionPoints", () => {
  it("caps points per day and keys rows by date", () => {
    const rows = contributionPoints([{ date: "2026-12-01", count: 500 }, { date: "2026-12-02", count: 0 }, { date: "2026-12-03", count: 2 }])
    expect(rows.map((r) => [r.ref, r.amount])).toEqual([["contrib:2026-12-01", DAILY_CONTRIBUTION_CAP], ["contrib:2026-12-03", 2]])
  })
})

describe("periods", () => {
  const at = new Date("2026-12-03T10:00:00Z")
  it("builds keys", () => {
    expect(periodKey("day", at)).toBe("day:2026-12-03")
    expect(periodKey("week", at)).toBe("week:2026-W49")
    expect(periodKey("month", at)).toBe("month:2026-12")
    expect(periodKey("year", at)).toBe("year:2026")
  })
  it("maps keys to date ranges", () => {
    expect(periodRange("week:2026-W49")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
    expect(periodRange("month:2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" })
    expect(periodRange("all")).toBeNull()
  })
})

describe("levels (carried over)", () => {
  it("matches the legacy formula", () => {
    expect(calculateCurrentLevel(0, "followers")).toBe(0)
    expect(calculateCurrentLevel(3, "account_age")).toBe(3)
  })
})
