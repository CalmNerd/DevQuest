export interface DayCount {
  date: string // YYYY-MM-DD
  count: number
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * Current and longest streak from daily contribution counts. A streak still counts as
 * current if the last active day is today or yesterday (today may not be over yet).
 */
export function computeStreaks(days: DayCount[], today: string): { current: number; longest: number } {
  const active = new Set(days.filter((d) => d.count > 0).map((d) => d.date))
  const sorted = [...active].sort()
  let longest = 0
  let run = 0
  let prev: string | null = null
  for (const day of sorted) {
    run = prev !== null && addDays(prev, 1) === day ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = day
  }

  let cursor = active.has(today) ? today : addDays(today, -1)
  let current = 0
  while (active.has(cursor)) {
    current++
    cursor = addDays(cursor, -1)
  }
  return { current, longest }
}
