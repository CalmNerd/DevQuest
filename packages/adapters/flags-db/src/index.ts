import { featureFlags, type Database } from "@devquest/db"
import type { FlagState, Flags } from "@devquest/ports"

/**
 * Flags in the feature_flags table, with env overrides on top:
 * FLAG_<KEY>=on|off (key upper-cased, dots and dashes as underscores) wins over the table.
 */
export class DbFlags implements Flags {
  private cache: { at: number; rows: FlagState[] } | null = null

  constructor(
    private readonly db: Database,
    private readonly opts: { env?: Record<string, string | undefined>; cacheMs?: number } = {},
  ) {}

  private override(key: string): boolean | null {
    const v = (this.opts.env ?? process.env)[`FLAG_${key.toUpperCase().replace(/[.-]/g, "_")}`]
    if (v === "on" || v === "true" || v === "1") return true
    if (v === "off" || v === "false" || v === "0") return false
    return null
  }

  async list(): Promise<FlagState[]> {
    const ttl = this.opts.cacheMs ?? 5000
    if (!this.cache || Date.now() - this.cache.at > ttl) {
      const rows = await this.db.select().from(featureFlags)
      this.cache = { at: Date.now(), rows: rows.map((r) => ({ key: r.key, enabled: r.enabled, description: r.description })) }
    }
    return this.cache.rows.map((f) => ({ ...f, enabled: this.override(f.key) ?? f.enabled }))
  }

  async isEnabled(key: string): Promise<boolean> {
    const o = this.override(key)
    if (o !== null) return o
    return (await this.list()).find((f) => f.key === key)?.enabled ?? false
  }

  async set(key: string, enabled: boolean): Promise<void> {
    await this.db
      .insert(featureFlags)
      .values({ key, enabled })
      .onConflictDoUpdate({ target: featureFlags.key, set: { enabled, updatedAt: new Date() } })
    this.cache = null
  }
}
