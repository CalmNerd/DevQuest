import { z } from "zod"
import type { CardData } from "@devquest/contracts"

/**
 * Share cards as plain SVG: crisp in GitHub READMEs, no font loading, no browser.
 * The web app serves /card/:login/:variant.svg directly and rasterises the same SVG to
 * PNG for social previews. Variants live in a registry; options are validated by zod.
 */

export const cardOptions = z.object({
  theme: z.enum(["light", "dark"]).default("dark"),
  hide: z
    .string()
    .optional()
    .transform((s) => new Set((s ?? "").split(",").map((x) => x.trim()).filter(Boolean))),
})
export type CardOptions = z.infer<typeof cardOptions>

const THEMES = {
  dark: { bg: "#0d1117", border: "#30363d", title: "#e6edf3", text: "#c9d1d9", muted: "#8b949e", accent: "#58a6ff", bar: "#21262d" },
  light: { bg: "#ffffff", border: "#d0d7de", title: "#1f2328", text: "#24292f", muted: "#57606a", accent: "#0969da", bar: "#eaeef2" },
} as const

const LANG_COLORS: Record<string, string> = {
  TypeScript: "#3178c6", JavaScript: "#f1e05a", Python: "#3572A5", Go: "#00ADD8", Rust: "#dea584", Java: "#b07219",
  "C++": "#f34b7d", C: "#555555", "C#": "#178600", Ruby: "#701516", PHP: "#4F5D95", Swift: "#F05138", Kotlin: "#A97BFF",
  Shell: "#89e051", HTML: "#e34c26", CSS: "#563d7c", Dart: "#00B4AB", Vue: "#41b883",
}

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[ch]!)
}

const fmt = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : n.toLocaleString("en-US"))

function frame(width: number, height: number, theme: CardOptions["theme"], title: string, body: string): string {
  const t = THEMES[theme]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<title>${escapeXml(title)}</title>
<style>
text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
.title{font-size:16px;font-weight:600;fill:${t.title}}
.label{font-size:13px;fill:${t.muted}}
.value{font-size:13px;font-weight:600;fill:${t.text}}
.big{font-size:28px;font-weight:700;fill:${t.accent}}
.foot{font-size:10px;fill:${t.muted}}
</style>
<rect x="0.5" y="0.5" rx="8" width="${width - 1}" height="${height - 1}" fill="${t.bg}" stroke="${t.border}"/>
${body}
</svg>`
}

type Renderer = (d: CardData, o: CardOptions) => string

function statsCard(d: CardData, o: CardOptions): string {
  const rows: [string, string, number][] = (
    [
      ["contributions", "Contributions", d.stats.contributions],
      ["stars", "Stars earned", d.stats.stars],
      ["prs", "Pull requests", d.stats.pullRequests],
      ["reviews", "Reviews", d.stats.reviews],
      ["issues", "Issues", d.stats.issues],
      ["followers", "Followers", d.stats.followers],
    ] as [string, string, number][]
  ).filter(([key]) => !o.hide.has(key))
  const height = 96 + rows.length * 24
  const name = d.name ?? d.login
  const lines = rows
    .map(([, label, value], i) => `<text x="24" y="${78 + i * 24}" class="label">${label}</text><text x="300" y="${78 + i * 24}" class="value" text-anchor="end">${fmt(value)}</text>`)
    .join("\n")
  const t = THEMES[o.theme]
  const power = `<text x="400" y="86" class="big" text-anchor="middle">${d.power.level}</text><text x="400" y="106" class="label" text-anchor="middle">power level</text>
<rect x="350" y="118" width="100" height="6" rx="3" fill="${t.bar}"/><rect x="350" y="118" width="${Math.round(d.power.progressPercent)}" height="6" rx="3" fill="${t.accent}"/>
${d.rank.points ? `<text x="400" y="146" class="value" text-anchor="middle">#${fmt(d.rank.points)} overall</text>` : ""}`
  return frame(475, Math.max(height, 170), o.theme, `${name}'s DevQuest stats`, `<text x="24" y="38" class="title">${escapeXml(name)}'s DevQuest stats</text>\n${lines}\n${power}`)
}

function streakCard(d: CardData, o: CardOptions): string {
  const t = THEMES[o.theme]
  const col = (x: number, value: number, label: string) =>
    `<text x="${x}" y="88" class="big" text-anchor="middle">${fmt(value)}</text><text x="${x}" y="112" class="label" text-anchor="middle">${label}</text>`
  return frame(
    475,
    150,
    o.theme,
    `${d.login}'s contribution streak`,
    `<text x="24" y="38" class="title">${escapeXml(d.name ?? d.login)} · streak</text>
${col(90, d.stats.contributions, "Total contributions")}
<line x1="170" y1="60" x2="170" y2="120" stroke="${t.border}"/>
${col(237, d.stats.currentStreak, "Current streak")}
<line x1="305" y1="60" x2="305" y2="120" stroke="${t.border}"/>
${col(385, d.stats.longestStreak, "Longest streak")}`,
  )
}

function languagesCard(d: CardData, o: CardOptions): string {
  const t = THEMES[o.theme]
  const langs = d.topLanguages.slice(0, 6)
  const total = langs.reduce((n, l) => n + l.bytes, 0) || 1
  let x = 24
  const bar = langs
    .map((l) => {
      const w = Math.max(2, Math.round((l.bytes / total) * 300))
      const seg = `<rect x="${x}" y="56" width="${w}" height="8" fill="${LANG_COLORS[l.name] ?? t.accent}"/>`
      x += w
      return seg
    })
    .join("")
  const legend = langs
    .map((l, i) => {
      const cx = 24 + (i % 2) * 160
      const cy = 92 + Math.floor(i / 2) * 22
      return `<circle cx="${cx + 5}" cy="${cy - 4}" r="5" fill="${LANG_COLORS[l.name] ?? t.accent}"/><text x="${cx + 16}" y="${cy}" class="value">${escapeXml(l.name)} <tspan class="label">${((l.bytes / total) * 100).toFixed(1)}%</tspan></text>`
    })
    .join("\n")
  const height = 100 + Math.ceil(Math.max(1, langs.length) / 2) * 22
  return frame(350, height, o.theme, `${d.login}'s top languages`, `<text x="24" y="38" class="title">Top languages</text>
<clipPath id="r"><rect x="24" y="56" width="300" height="8" rx="4"/></clipPath><g clip-path="url(#r)">${bar || `<rect x="24" y="56" width="300" height="8" fill="${t.bar}"/>`}</g>
${legend || `<text x="24" y="92" class="label">No language data yet</text>`}`)
}

function gameCard(d: CardData, o: CardOptions): string {
  const t = THEMES[o.theme]
  const name = d.name ?? d.login
  const g = d.game
  const col = (x: number, value: string, label: string) =>
    `<text x="${x}" y="88" class="big" text-anchor="middle">${value}</text><text x="${x}" y="112" class="label" text-anchor="middle">${label}</text>`
  const body = g
    ? `${col(90, fmt(g.rating), "Duel rating")}
<line x1="170" y1="60" x2="170" y2="120" stroke="${t.border}"/>
${col(237, g.rank ? `#${fmt(g.rank)}` : "–", "Ranked")}
<line x1="305" y1="60" x2="305" y2="120" stroke="${t.border}"/>
${col(385, `${g.wins}/${g.games}`, "Duels won")}
${g.bestDaily !== null ? `<text x="24" y="140" class="foot">Best daily challenge score: ${fmt(g.bestDaily)}</text>` : ""}`
    : `<text x="24" y="88" class="label">No ranked duels yet. Play at DevQuest Games.</text>`
  return frame(475, 155, o.theme, `${name}'s DevQuest games`, `<text x="24" y="38" class="title">${escapeXml(name)} · games</text>\n${body}`)
}

function gsocCard(d: CardData, o: CardOptions): string {
  const t = THEMES[o.theme]
  const name = d.name ?? d.login
  const g = d.gsoc
  if (!g) return frame(475, 110, o.theme, `${name}'s GSoC prep`, `<text x="24" y="38" class="title">${escapeXml(name)} · GSoC prep</text><text x="24" y="76" class="label">No target organizations picked yet.</text>`)
  const cells: [string, number][] = [["PRs", g.prs], ["Merged", g.mergedPrs], ["Issues", g.issues], ["Reviews", g.reviews]]
  const cols = cells.map(([label, v], i) => `<text x="${70 + i * 110}" y="92" class="big" text-anchor="middle">${fmt(v)}</text><text x="${70 + i * 110}" y="114" class="label" text-anchor="middle">${label}</text>`).join("\n")
  const orgs = g.orgs.slice(0, 3).join(", ") + (g.orgs.length > 3 ? ` +${g.orgs.length - 3}` : "")
  return frame(475, 160, o.theme, `${name}'s GSoC prep`, `<text x="24" y="38" class="title">${escapeXml(name)} · GSoC prep</text>
<text x="24" y="58" class="label" fill="${t.muted}">${escapeXml(orgs)}</text>
${cols}
<text x="24" y="145" class="foot">Activity in target organizations, counted by DevQuest</text>`)
}

export const CARD_VARIANTS: Record<string, Renderer> = {
  stats: statsCard,
  streak: streakCard,
  languages: languagesCard,
  game: gameCard,
  gsoc: gsocCard,
}
export type CardVariant = keyof typeof CARD_VARIANTS

export function renderCard(variant: string, data: CardData, options: CardOptions): string | null {
  const r = CARD_VARIANTS[variant]
  return r ? r(data, options) : null
}

/** Copy-ready README Markdown for a card. */
export function cardMarkdown(origin: string, login: string, variant: string, theme: CardOptions["theme"] = "dark"): string {
  const url = `${origin}/card/${encodeURIComponent(login)}/${variant}.svg?theme=${theme}`
  return `[![${login}'s DevQuest ${variant}](${url})](${origin}/u/${encodeURIComponent(login)})`
}
