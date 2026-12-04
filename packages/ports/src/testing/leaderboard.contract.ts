import { beforeEach, describe, expect, it } from "vitest"
import type { Leaderboard, LeaderboardKey } from "../leaderboard"

export function leaderboardContract(name: string, factory: () => Promise<Leaderboard>) {
  describe(`Leaderboard contract: ${name}`, () => {
    let lb: Leaderboard
    let key: LeaderboardKey
    beforeEach(async () => {
      lb = await factory()
      key = { metric: "points", period: `contract-${Math.random().toString(36).slice(2)}`, scope: "global" }
      await lb.replace(key, [
        { userId: "a", value: 10 },
        { userId: "b", value: 30 },
        { userId: "c", value: 20 },
        { userId: "d", value: 5 },
        { userId: "e", value: 1 },
      ])
    })

    it("ranks by value descending", async () => {
      const top = await lb.range(key, { offset: 0, limit: 3 })
      expect(top.map((e) => [e.userId, e.rank])).toEqual([["b", 1], ["c", 2], ["a", 3]])
    })

    it("pages with offset", async () => {
      const page = await lb.range(key, { offset: 3, limit: 10 })
      expect(page.map((e) => e.userId)).toEqual(["d", "e"])
    })

    it("finds a user's rank and the users around them", async () => {
      expect(await lb.rankOf(key, "a")).toEqual({ userId: "a", value: 10, rank: 3 })
      expect(await lb.rankOf(key, "zz")).toBeNull()
      const around = await lb.around(key, "a", 1)
      expect(around.map((e) => e.userId)).toEqual(["c", "a", "d"])
    })

    it("replaces the board wholesale", async () => {
      await lb.replace(key, [{ userId: "z", value: 99 }])
      expect((await lb.range(key, { offset: 0, limit: 10 })).map((e) => e.userId)).toEqual(["z"])
    })
  })
}
