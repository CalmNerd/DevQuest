import { realtimeContract } from "@devquest/ports/testing"
import { MemoryBus, MemoryRealtime } from "../src"

realtimeContract("memory", async () => {
  const bus = new MemoryBus()
  return { a: new MemoryRealtime(bus), b: new MemoryRealtime(bus), cleanup: async () => {} }
})
