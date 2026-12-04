import type { Realtime, RealtimeEvent } from "@devquest/ports"

/** In-process pub/sub for tests and single-node development. A shared bus lets two handles talk. */
export class MemoryBus {
  readonly handlers = new Map<string, Set<{ fn: (e: RealtimeEvent) => void; member?: string }>>()
}

export class MemoryRealtime implements Realtime {
  constructor(private readonly bus = new MemoryBus()) {}

  async publish(room: string, event: string, data: unknown) {
    for (const h of this.bus.handlers.get(room) ?? []) queueMicrotask(() => h.fn({ room, event, data }))
  }

  async subscribe(room: string, fn: (e: RealtimeEvent) => void, member?: string) {
    const entry = { fn, member }
    if (!this.bus.handlers.has(room)) this.bus.handlers.set(room, new Set())
    this.bus.handlers.get(room)!.add(entry)
    return async () => {
      this.bus.handlers.get(room)?.delete(entry)
    }
  }

  async presence(room: string) {
    return [...new Set([...(this.bus.handlers.get(room) ?? [])].map((h) => h.member).filter((m): m is string => !!m))]
  }
}
