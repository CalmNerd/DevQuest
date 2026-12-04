import crypto from "node:crypto"
import { sql } from "drizzle-orm"
import { EVENT_ACHIEVEMENTS } from "@devquest/core"
import { pointsLedger, userAchievements, type Database } from "@devquest/db"
import { getGame, type Game } from "@devquest/games"
import { ApiError } from "../../http/errors"

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0]
export type DbOrTx = Database | Tx

/** Every round has a deadline; a small grace absorbs network latency. */
export const ROUND_LIMIT_MS = 20_000
export const GRACE_MS = 1_500

export const newSeed = () => crypto.randomBytes(12).toString("base64url")

export function gameOr404(code: string): Game {
  const g = getGame(code)
  if (!g) throw new ApiError(404, "not_found", `No game called ${code}`)
  return g
}

export const gameInfo = (g: Game) => ({ code: g.code, title: g.title, description: g.description })

/** A ledger row for a game result. Keyed by ref, so finishing twice can't pay twice. */
export async function award(db: DbOrTx, userId: string, source: "game" | "gsoc" | "achievement", ref: string, amount: number, at = new Date()) {
  if (amount <= 0) return
  await db.insert(pointsLedger).values({ userId, source, ref, amount, occurredAt: at }).onConflictDoNothing()
}

/** Unlocks a one-off achievement and pays its points once. Returns true on the first unlock. */
export async function unlockEventAchievement(db: DbOrTx, userId: string, code: keyof typeof EVENT_ACHIEVEMENTS, at = new Date()) {
  const def = EVENT_ACHIEVEMENTS[code]
  const inserted = await db.insert(userAchievements).values({ userId, code, level: 1, unlockedAt: at }).onConflictDoNothing().returning({ code: userAchievements.code })
  if (!inserted.length) return false
  await award(db, userId, "achievement", `ach:${code}:1`, def.points, at)
  return true
}

export const isUniqueViolation = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } }
  return err?.code === "23505" || err?.cause?.code === "23505"
}

export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10)
export const nowSql = sql`now()`
