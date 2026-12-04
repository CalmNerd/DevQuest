/** Helpers shared by issue, repo and GSoC ingestion. */

const BEGINNER = /good[\s-]?first[\s-]?issue|beginner|first[\s-]?timers?|easy|starter|newcomer|low[\s-]hanging/i
const INTERMEDIATE = /help[\s-]?wanted|medium|intermediate/i
const ADVANCED = /hard|advanced|complex|expert/i

export type Difficulty = "beginner" | "intermediate" | "advanced"

/** Difficulty from labels; null when the labels say nothing about it. */
export function difficultyFromLabels(labels: string[]): Difficulty | null {
  if (labels.some((l) => BEGINNER.test(l))) return "beginner"
  if (labels.some((l) => ADVANCED.test(l))) return "advanced"
  if (labels.some((l) => INTERMEDIATE.test(l))) return "intermediate"
  return null
}

/** URL-safe slug for GSoC org names ("52°North Initiative…" → "52-north-initiative…"). */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 82)
  // Trim dashes without an anchored-alternation regex (CodeQL: polynomial regex on library input).
  let start = 0
  let end = slug.length
  while (start < end && slug[start] === "-") start++
  while (end > start && slug[end - 1] === "-") end--
  return slug.slice(start, end).slice(0, 80)
}

/**
 * GitHub org guessed from an org's links. Only github.com URLs count; a homepage on its own
 * domain needs an admin to map it.
 */
export function githubOrgFromUrls(urls: (string | null | undefined)[]): string | null {
  for (const raw of urls) {
    if (!raw) continue
    try {
      const u = new URL(raw)
      if (u.hostname !== "github.com" && u.hostname !== "www.github.com") continue
      const owner = u.pathname.split("/").filter(Boolean)[0]
      if (owner && /^[A-Za-z0-9-]{1,39}$/.test(owner) && !["orgs", "sponsors", "topics", "features"].includes(owner)) return owner
    } catch {
      // not a URL
    }
  }
  return null
}

/** Star bands for the repo crawl. Each band is split by creation date until it fits under 1,000 results. */
export const STAR_BANDS: [number, number | null][] = [
  [50000, null],
  [20000, 49999],
  [10000, 19999],
  [5000, 9999],
  [2000, 4999],
  [1000, 1999],
  [500, 999],
  [200, 499],
  [100, 199],
]

/** Halve a date window ("YYYY-MM-DD"). Returns null when it can't be split further. */
export function splitDateWindow(from: string, to: string): [[string, string], [string, string]] | null {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  if (b - a < 2 * 86_400_000) return null
  const mid = new Date(a + Math.floor((b - a) / 86_400_000 / 2) * 86_400_000)
  const midStr = mid.toISOString().slice(0, 10)
  const next = new Date(mid.getTime() + 86_400_000).toISOString().slice(0, 10)
  return [
    [from, midStr],
    [next, to],
  ]
}
