import { describe, expect, it } from "vitest"
import { parseBackendEnv } from "../src/index"

const base = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  WEB_ORIGIN: "http://localhost:3000",
  SESSION_SECRET: "x".repeat(32),
  TOKEN_KEYS: `1:${"a".repeat(64)}`,
  GITHUB_APP_CLIENT_ID: "Iv1.x",
  GITHUB_APP_CLIENT_SECRET: "s",
}

describe("parseBackendEnv", () => {
  it("parses a minimal valid env with defaults", () => {
    const env = parseBackendEnv(base)
    expect(env.JOBS_DRIVER).toBe("pgboss")
    expect(env.TOKEN_KEYS).toEqual([{ version: 1, key: "a".repeat(64) }])
  })

  it("rejects weak secrets", () => {
    expect(() => parseBackendEnv({ ...base, SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/)
    expect(() => parseBackendEnv({ ...base, TOKEN_KEYS: "1:abc" })).toThrow(/TOKEN_KEYS/)
  })

  it("parses several token keys, first one current", () => {
    const env = parseBackendEnv({ ...base, TOKEN_KEYS: `2:${"b".repeat(64)},1:${"a".repeat(64)}` })
    expect(env.TOKEN_KEYS.map((k) => k.version)).toEqual([2, 1])
  })

  it("requires https and a real job queue in production", () => {
    expect(() => parseBackendEnv({ ...base, NODE_ENV: "production" })).toThrow(/https/)
    expect(() => parseBackendEnv({ ...base, NODE_ENV: "production", WEB_ORIGIN: "https://x.dev", JOBS_DRIVER: "memory" })).toThrow(/memory/)
  })

  it("requires Upstash credentials for the upstash cache", () => {
    expect(() => parseBackendEnv({ ...base, CACHE_DRIVER: "upstash" })).toThrow(/UPSTASH/)
  })
})
