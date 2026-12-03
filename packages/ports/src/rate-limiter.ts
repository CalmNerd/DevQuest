export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetSeconds: number
}

export interface RateLimiter {
  /** Token bucket: `limit` requests per `windowSeconds` per key. */
  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>
}
