import type { Cache, CacheSetOptions } from "@devquest/ports"

export class MemoryCache implements Cache {
  private readonly store = new Map<string, { value: unknown; expiresAt: number | null }>()
  private readonly tags = new Map<string, Set<string>>()

  async get<T>(key: string): Promise<T | null> {
    const hit = this.store.get(key)
    if (!hit) return null
    if (hit.expiresAt !== null && hit.expiresAt <= Date.now()) {
      this.store.delete(key)
      return null
    }
    return structuredClone(hit.value) as T
  }

  async set<T>(key: string, value: T, opts: CacheSetOptions = {}): Promise<void> {
    this.store.set(key, { value: structuredClone(value), expiresAt: opts.ttlSeconds ? Date.now() + opts.ttlSeconds * 1000 : null })
    for (const tag of opts.tags ?? []) {
      if (!this.tags.has(tag)) this.tags.set(tag, new Set())
      this.tags.get(tag)!.add(key)
    }
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key)
  }

  async invalidateTag(tag: string): Promise<void> {
    for (const key of this.tags.get(tag) ?? []) this.store.delete(key)
    this.tags.delete(tag)
  }
}
