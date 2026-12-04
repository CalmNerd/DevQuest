import { describe, expect, it } from "vitest"
import { check, GAMES, generate, rateDuel, roundSeed, score, timingFlags, updateRating, rng } from "../src"

describe("games", () => {
  for (const game of Object.values(GAMES)) {
    describe(game.code, () => {
      it("is deterministic for a seed and hides the answer", () => {
        for (const d of [1, 2, 3]) {
          for (let i = 0; i < 50; i++) {
            const seed = roundSeed(`s${i}`, d)
            const q1 = generate(game, seed, d)
            expect(generate(game, seed, d)).toEqual(q1)
            expect(q1).not.toHaveProperty("answer")
            expect(q1.choices.length).toBeGreaterThanOrEqual(3)
            expect(new Set(q1.choices).size).toBe(q1.choices.length)
            const round = game.round(rng(seed), d)
            expect(check(game, seed, d, round.answer).correct).toBe(true)
            expect(check(game, seed, d, (round.answer + 1) % q1.choices.length).correct).toBe(false)
          }
        }
      })
    })
  }

  it("computes correct JS outputs", () => {
    // Spot-check the guess-output templates by evaluating their code.
    for (let i = 0; i < 200; i++) {
      const round = GAMES["guess-output"].round(rng(`eval${i}`), 2)
      const logs: string[] = []
      const fakeConsole = { log: (...args: unknown[]) => logs.push(args.map((a) => (Array.isArray(a) ? `[ ${a.join(", ")} ]` : String(a))).join(" ")) }
      new Function("console", round.code!)(fakeConsole)
      const expected = round.choices[round.answer] === "(empty string)" ? "" : round.choices[round.answer]
      expect(logs[0]).toBe(expected)
    }
  })

  it("scores speed and streaks, and nothing for wrong answers", () => {
    expect(score({ correct: false, timeMs: 100, streak: 3, difficulty: 2, limitMs: 20000 })).toBe(0)
    expect(score({ correct: true, timeMs: 0, streak: 0, difficulty: 1, limitMs: 20000 })).toBe(20)
    expect(score({ correct: true, timeMs: 20000, streak: 10, difficulty: 3, limitMs: 20000 })).toBe(40)
  })

  it("flags implausible timing", () => {
    expect(timingFlags([1, 2, 3].map(() => ({ timeMs: 150, correct: true })))).toContain("too_fast")
    expect(timingFlags([2000, 2010, 2005, 2002, 2008].map((timeMs) => ({ timeMs, correct: true })))).toContain("uniform_timing")
    expect(timingFlags([1200, 4000, 2500, 7000, 3100].map((timeMs) => ({ timeMs, correct: true })))).toEqual([])
  })
})

describe("glicko-2", () => {
  it("matches Glickman's worked example", () => {
    const r = updateRating({ rating: 1500, rd: 200, vol: 0.06 }, [
      { opponent: { rating: 1400, rd: 30, vol: 0.06 }, score: 1 },
      { opponent: { rating: 1550, rd: 100, vol: 0.06 }, score: 0 },
      { opponent: { rating: 1700, rd: 300, vol: 0.06 }, score: 0 },
    ])
    expect(r.rating).toBeCloseTo(1464.06, 1)
    expect(r.rd).toBeCloseTo(151.52, 1)
    expect(r.vol).toBeCloseTo(0.05999, 4)
  })

  it("moves the winner up and the loser down", () => {
    const { a, b } = rateDuel({ rating: 1500, rd: 350, vol: 0.06 }, { rating: 1500, rd: 350, vol: 0.06 }, 1)
    expect(a.rating).toBeGreaterThan(1500)
    expect(b.rating).toBeLessThan(1500)
    expect(a.rd).toBeLessThan(350)
  })
})
