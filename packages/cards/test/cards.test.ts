import { describe, expect, it } from "vitest"
import { cardMarkdown, cardOptions, CARD_VARIANTS, renderCard } from "../src/index"
import type { CardData } from "@devquest/contracts"

const data: CardData = {
  login: "octo",
  name: "Octo <script>",
  avatarUrl: null,
  syncedAt: null,
  stats: { contributions: 12345, stars: 42, followers: 7, pullRequests: 3, reviews: 1, issues: 2, currentStreak: 5, longestStreak: 30 },
  topLanguages: [{ name: "TypeScript", bytes: 300 }, { name: "Go", bytes: 100 }],
  power: { points: 500, level: 3, progressPercent: 40, pointsToNext: 60 },
  rank: { points: 4, periodKey: "all" },
  achievements: [],
  game: { rating: 1612, games: 9, wins: 6, rank: 3, bestDaily: 210 },
  gsoc: { orgs: ["Python <Software> Foundation", "Jenkins"], prs: 4, mergedPrs: 2, issues: 3, reviews: 1 },
}

describe("cards", () => {
  it("renders every variant as escaped SVG", () => {
    for (const v of Object.keys(CARD_VARIANTS)) {
      const svg = renderCard(v, data, cardOptions.parse({}))!
      expect(svg.startsWith("<svg")).toBe(true)
      expect(svg).not.toContain("<script>")
    }
  })

  it("renders the game and GSoC variants, with and without data", () => {
    const game = renderCard("game", data, cardOptions.parse({}))!
    expect(game).toContain("1,612")
    expect(game).toContain("6/9")
    const gsoc = renderCard("gsoc", data, cardOptions.parse({}))!
    expect(gsoc).toContain("Python &lt;Software&gt; Foundation")
    expect(renderCard("game", { ...data, game: null }, cardOptions.parse({}))).toContain("No ranked duels yet")
    expect(renderCard("gsoc", { ...data, gsoc: null }, cardOptions.parse({}))).toContain("No target organizations")
  })

  it("validates options and hides rows", () => {
    expect(() => cardOptions.parse({ theme: "neon" })).toThrow()
    const svg = renderCard("stats", data, cardOptions.parse({ hide: "stars,followers" }))!
    expect(svg).not.toContain("Stars earned")
    expect(svg).toContain("12.3k")
  })

  it("returns null for unknown variants and builds README markdown", () => {
    expect(renderCard("nope", data, cardOptions.parse({}))).toBeNull()
    expect(cardMarkdown("https://devquest.app", "octo", "streak")).toBe("[![octo's DevQuest streak](https://devquest.app/card/octo/streak.svg?theme=dark)](https://devquest.app/u/octo)")
  })
})
