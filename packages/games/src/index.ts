import type { Game } from "./engine"
import { bigO } from "./games/big-o"
import { guessOutput } from "./games/guess-output"
import { httpStatus } from "./games/http-status"

export * from "./engine"
export * from "./glicko2"
export { rng, choices, type Rng } from "./rng"

/** Game registry. Adding a game is one file and one line here. */
export const GAMES: Record<string, Game> = Object.fromEntries([guessOutput, bigO, httpStatus].map((g) => [g.code, g]))
export const GAME_CODES = Object.keys(GAMES) as [string, ...string[]]

export function getGame(code: string): Game | null {
  return GAMES[code] ?? null
}
