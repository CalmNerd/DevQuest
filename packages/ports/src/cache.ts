export interface CacheSetOptions {
  ttlSeconds?: number
  /** Tags for grouped invalidation, e.g. ['user:42']. */
  tags?: string[]
}

export interface Cache {
  get<T>(key: string): Promise<T | null>
  set<T>(key: string, value: T, opts?: CacheSetOptions): Promise<void>
  delete(key: string): Promise<void>
  invalidateTag(tag: string): Promise<void>
}
