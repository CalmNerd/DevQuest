import { beforeEach, describe, expect, it } from "vitest"
import type { Flags } from "../flags"

export function flagsContract(name: string, factory: () => Promise<Flags>) {
  describe(`Flags contract: ${name}`, () => {
    let flags: Flags
    beforeEach(async () => {
      flags = await factory()
    })

    it("treats unknown flags as off", async () => {
      expect(await flags.isEnabled(`contract.unknown.${Date.now()}`)).toBe(false)
    })

    it("turns a flag on and off and lists it", async () => {
      const key = `contract.f.${Date.now()}`
      await flags.set(key, true)
      expect(await flags.isEnabled(key)).toBe(true)
      expect((await flags.list()).find((f) => f.key === key)?.enabled).toBe(true)
      await flags.set(key, false)
      expect(await flags.isEnabled(key)).toBe(false)
    })
  })
}
