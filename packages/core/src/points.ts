import type { DayCount } from "./streaks"

/**
 * Points rules are pure functions from events to ledger rows. The ledger is append-only
 * and keyed by (user, source, ref), so rules can change and the ledger can be replayed.
 */
export interface LedgerRow {
  source: "github" | "achievement" | "game" | "gsoc"
  amount: number
  ref: string
  occurredAt: Date
}

/** Daily cap keeps spam commits from dominating boards (see the plan's risk table). */
export const DAILY_CONTRIBUTION_CAP = 20
export const POINTS_PER_CONTRIBUTION = 1

export function contributionPoints(days: DayCount[]): LedgerRow[] {
  return days
    .filter((d) => d.count > 0)
    .map((d) => ({
      source: "github" as const,
      amount: Math.min(d.count, DAILY_CONTRIBUTION_CAP) * POINTS_PER_CONTRIBUTION,
      ref: `contrib:${d.date}`,
      occurredAt: new Date(`${d.date}T12:00:00Z`),
    }))
}
