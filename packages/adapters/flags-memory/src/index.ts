import type { FlagState, Flags } from "@devquest/ports"

export class MemoryFlags implements Flags {
  private readonly flags = new Map<string, FlagState>()
  constructor(initial: Record<string, boolean> = {}) {
    for (const [key, enabled] of Object.entries(initial)) this.flags.set(key, { key, enabled })
  }
  async isEnabled(key: string) {
    return this.flags.get(key)?.enabled ?? false
  }
  async list() {
    return [...this.flags.values()]
  }
  async set(key: string, enabled: boolean) {
    this.flags.set(key, { key, enabled, description: this.flags.get(key)?.description })
  }
}
