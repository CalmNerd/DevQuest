/**
 * Seeded randomness. Every game is a pure function of a seed string, so the server can
 * regenerate any round to check an answer without storing it.
 */

/** 32-bit hash of a string (xmur3). */
function hash(seed: string): number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return (h ^= h >>> 16) >>> 0
}

export interface Rng {
  /** Float in [0, 1). */
  next(): number
  /** Integer in [min, max]. */
  int(min: number, max: number): number
  pick<T>(xs: readonly T[]): T
  shuffle<T>(xs: readonly T[]): T[]
}

/** mulberry32 seeded from the string hash. */
export function rng(seed: string): Rng {
  let a = hash(seed)
  const next = () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1))
  return {
    next,
    int,
    pick: (xs) => xs[int(0, xs.length - 1)],
    shuffle: (xs) => {
      const out = [...xs]
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i)
        ;[out[i], out[j]] = [out[j], out[i]]
      }
      return out
    },
  }
}

/** Puts the right answer among distractors at a seeded position. Returns choices and the index. */
export function choices(r: Rng, correct: string, distractors: string[], count = 4): { choices: string[]; answer: number } {
  const unique = [...new Set(distractors.filter((d) => d !== correct))]
  const picked = r.shuffle(unique).slice(0, count - 1)
  const all = r.shuffle([correct, ...picked])
  return { choices: all, answer: all.indexOf(correct) }
}
