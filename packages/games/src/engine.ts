import { rng, type Rng } from "./rng"

/**
 * Game engine. Every game implements one interface and is a pure, deterministic function
 * of (seed, difficulty): the client only ever receives `question`, and the server
 * regenerates the round from the seed to check an answer.
 */

/** What the client sees. Multiple choice keeps checking exact and games quick to add. */
export interface Question {
  prompt: string
  /** Optional code block shown under the prompt. */
  code?: string
  language?: string
  choices: string[]
}

export interface Round extends Question {
  /** Index into choices. Never sent to the client. */
  answer: number
  /** Shown after answering. */
  explanation?: string
}

export interface CheckResult {
  correct: boolean
  correctIndex: number
  detail?: string
}

export interface Game {
  code: string
  title: string
  description: string
  /** Round from a seed; difficulty is 1 (easy) to 3 (hard). */
  round(r: Rng, difficulty: number): Round
}

export const DIFFICULTIES = [1, 2, 3] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

/** Seed for one round of a session or match. */
export const roundSeed = (seed: string, round: number) => `${seed}#${round}`

export function generate(game: Game, seed: string, difficulty: number): Question {
  const { answer: _a, explanation: _e, ...question } = game.round(rng(seed), difficulty)
  return question
}

export function check(game: Game, seed: string, difficulty: number, answer: number): CheckResult {
  const round = game.round(rng(seed), difficulty)
  return { correct: answer === round.answer, correctIndex: round.answer, detail: round.explanation }
}

/** Points for one answer: base for correct, a speed bonus inside the time limit, and a streak bonus. */
export function score(result: { correct: boolean; timeMs: number; streak: number; difficulty: number; limitMs: number }): number {
  if (!result.correct) return 0
  const base = 10 * result.difficulty
  const speed = Math.max(0, Math.round(10 * (1 - result.timeMs / result.limitMs)))
  const streak = Math.min(result.streak, 5) * 2
  return base + speed + streak
}

/** Answers faster than a human can read the question are suspicious. */
export const MIN_HUMAN_MS = 400

/**
 * Timing check over a session's answers. Flags a run of implausibly fast correct answers or
 * near-identical timings (bots tend to answer on a fixed delay).
 */
export function timingFlags(times: { timeMs: number; correct: boolean }[]): string[] {
  const flags: string[] = []
  const fastCorrect = times.filter((t) => t.correct && t.timeMs < MIN_HUMAN_MS).length
  if (fastCorrect >= 3) flags.push("too_fast")
  if (times.length >= 5) {
    const ms = times.map((t) => t.timeMs)
    const mean = ms.reduce((a, b) => a + b, 0) / ms.length
    const sd = Math.sqrt(ms.reduce((a, b) => a + (b - mean) ** 2, 0) / ms.length)
    if (mean > 0 && sd / mean < 0.03) flags.push("uniform_timing")
  }
  return flags
}
