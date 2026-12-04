import { describe, expect, it } from "vitest"
import type { Realtime, RealtimeEvent } from "../future"
import { waitFor } from "./wait"

/** Shared behaviour every Realtime adapter must pass. `make` may return two handles to test cross-instance delivery. */
export function realtimeContract(name: string, make: () => Promise<{ a: Realtime; b: Realtime; cleanup: () => Promise<void> }>) {
  describe(`Realtime contract: ${name}`, () => {
    it("delivers published events to subscribers of the room only", async () => {
      const { a, b, cleanup } = await make()
      const got: RealtimeEvent[] = []
      const other: RealtimeEvent[] = []
      const off = await b.subscribe("room-1", (e) => got.push(e), "u1")
      const off2 = await b.subscribe("room-2", (e) => other.push(e))
      await a.publish("room-1", "round", { n: 1 })
      await waitFor(() => got.length === 1)
      expect(got[0]).toEqual({ room: "room-1", event: "round", data: { n: 1 } })
      expect(other).toEqual([])
      await off()
      await off2()
      await cleanup()
    })

    it("stops delivering after unsubscribe and tracks presence", async () => {
      const { a, b, cleanup } = await make()
      const got: RealtimeEvent[] = []
      const off = await b.subscribe("room-3", (e) => got.push(e), "alice")
      expect(await b.presence("room-3")).toEqual(["alice"])
      await off()
      expect(await b.presence("room-3")).toEqual([])
      await a.publish("room-3", "x", 1)
      await new Promise((r) => setTimeout(r, 100))
      expect(got).toEqual([])
      await cleanup()
    })
  })
}
