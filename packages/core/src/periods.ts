/** Period keys used by leaderboards: day, ISO week, month, year, all time, rolling 30 days. */
export type PeriodKind = "day" | "week" | "month" | "year" | "all" | "rolling30"

export function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  return { year: d.getUTCFullYear(), week }
}

export function periodKey(kind: PeriodKind, at: Date): string {
  const iso = at.toISOString()
  switch (kind) {
    case "day":
      return `day:${iso.slice(0, 10)}`
    case "week": {
      const { year, week } = isoWeek(at)
      return `week:${year}-W${String(week).padStart(2, "0")}`
    }
    case "month":
      return `month:${iso.slice(0, 7)}`
    case "year":
      return `year:${iso.slice(0, 4)}`
    case "all":
      return "all"
    case "rolling30":
      return "rolling30"
  }
}

/** Inclusive [from, to] date range (YYYY-MM-DD) covered by a period key; null for all time. */
export function periodRange(key: string): { from: string; to: string } | null {
  if (key === "all") return null
  const [kind, value] = key.split(":")
  const fmt = (d: Date) => d.toISOString().slice(0, 10)
  switch (kind) {
    case "day":
      return { from: value, to: value }
    case "month": {
      const [y, m] = value.split("-").map(Number)
      return { from: fmt(new Date(Date.UTC(y, m - 1, 1))), to: fmt(new Date(Date.UTC(y, m, 0))) }
    }
    case "year":
      return { from: `${value}-01-01`, to: `${value}-12-31` }
    case "week": {
      const [y, w] = value.split("-W").map(Number)
      const jan4 = new Date(Date.UTC(y, 0, 4))
      const monday = new Date(jan4)
      monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (w - 1) * 7)
      const sunday = new Date(monday)
      sunday.setUTCDate(monday.getUTCDate() + 6)
      return { from: fmt(monday), to: fmt(sunday) }
    }
    default:
      throw new Error(`Unknown period key: ${key}`)
  }
}

/** The key of the period of the same kind that came right before `key` (for rank-change arrows). */
export function previousPeriodKey(key: string): string | null {
  // A rolling window has no previous period of its own.
  if (key === "rolling30") return null
  const range = periodRange(key)
  if (!range) return null
  const kind = key.split(":")[0] as PeriodKind
  const dayBefore = new Date(`${range.from}T12:00:00Z`)
  dayBefore.setUTCDate(dayBefore.getUTCDate() - 1)
  return periodKey(kind, dayBefore)
}

/** Period keys that ended on `day` (YYYY-MM-DD), to be frozen into the archive. */
export function periodsEndingOn(day: string): string[] {
  const at = new Date(`${day}T12:00:00Z`)
  return (["day", "week", "month", "year"] as const).map((k) => periodKey(k, at)).filter((key) => periodRange(key)!.to === day)
}
