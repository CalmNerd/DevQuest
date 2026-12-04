import { beforeEach, describe, expect, it } from "vitest"
import type { Cache } from "../cache"

export function cacheContract(name: string, factory: () => Promise<Cache>) {
  describe(`Cache contract: ${name}`, () => {
    let cache: Cache
    const k = (s: string) => `contract:${Math.random().toString(36).slice(2)}:${s}`
    beforeEach(async () => {
      cache = await factory()
    })

    it("round-trips JSON values", async () => {
      const key = k("a")
      await cache.set(key, { n: 1, list: ["x"] })
      expect(await cache.get(key)).toEqual({ n: 1, list: ["x"] })
    })

    it("returns null for missing keys and after delete", async () => {
      const key = k("b")
      expect(await cache.get(key)).toBeNull()
      await cache.set(key, 1)
      await cache.delete(key)
      expect(await cache.get(key)).toBeNull()
    })

    it("expires values after their TTL", async () => {
      const key = k("c")
      await cache.set(key, "v", { ttlSeconds: 1 })
      await new Promise((r) => setTimeout(r, 1200))
      expect(await cache.get(key)).toBeNull()
    }, 5000)

    it("invalidates every key with a tag", async () => {
      const tag = k("tag")
      const [x, y, z] = [k("x"), k("y"), k("z")]
      await cache.set(x, 1, { tags: [tag] })
      await cache.set(y, 2, { tags: [tag] })
      await cache.set(z, 3)
      await cache.invalidateTag(tag)
      expect(await cache.get(x)).toBeNull()
      expect(await cache.get(y)).toBeNull()
      expect(await cache.get(z)).toBe(3)
    })
  })
}
