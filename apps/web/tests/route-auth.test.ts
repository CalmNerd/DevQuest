import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Phase 0 exit checks: a forged user_id cookie gets a 401, and routes that change state
 * reject callers without a valid session. The session store is mocked so no database is needed.
 */
const sessionRows = new Map<string, string>()
vi.mock("@/lib/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/session")>()
  return {
    ...actual,
    getSessionUserId: vi.fn(async (req: NextRequest) => {
      const id = actual.getSessionId(req)
      return id ? sessionRows.get(id) ?? null : null
    }),
    destroySession: vi.fn(async () => {}),
  }
})

const usersById: Record<string, { id: string; githubId: string; username: string; githubToken: string | null }> = {
  github_1: { id: "github_1", githubId: "1", username: "admin", githubToken: null },
  github_2: { id: "github_2", githubId: "2", username: "someone", githubToken: "secret" },
}
vi.mock("@/services/database/drizzle.service", () => ({
  drizzleService: { getUserById: vi.fn(async (id: string) => usersById[id] ?? null) },
}))
vi.mock("@/services/api/session-background.service", () => ({
  sessionBackgroundService: {
    getStatus: () => ({ isRunning: false, sessionService: {}, backgroundService: {} }),
    getConfig: () => ({ sessionService: {}, backgroundService: {} }),
    stop: vi.fn(),
  },
}))

const VALID = "a".repeat(43)
function req(path: string, init: { method?: string; cookies?: Record<string, string>; body?: unknown } = {}) {
  const headers = new Headers()
  if (init.cookies) headers.set("cookie", Object.entries(init.cookies).map(([k, v]) => `${k}=${v}`).join("; "))
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method: init.method ?? "GET",
    headers,
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
}

beforeEach(() => {
  sessionRows.clear()
  sessionRows.set(VALID, "github_2")
  process.env.ADMIN_GITHUB_IDS = "1"
})

describe("/api/auth/me", () => {
  it("returns 401 for a forged user_id cookie", async () => {
    const { GET } = await import("@/app/api/auth/me/route")
    const res = await GET(req("/api/auth/me", { cookies: { user_id: "github_1" } }))
    expect(res.status).toBe(401)
  })

  it("returns the user for a valid session, without the token", async () => {
    const { GET } = await import("@/app/api/auth/me/route")
    const res = await GET(req("/api/auth/me", { cookies: { dq_legacy_session: VALID } }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.user.username).toBe("someone")
    expect(body.user.githubToken).toBeUndefined()
    expect(body.user.isAdmin).toBe(false)
  })
})

describe("/api/background-service", () => {
  it("rejects anonymous callers", async () => {
    const { POST } = await import("@/app/api/background-service/route")
    const res = await POST(req("/api/background-service", { method: "POST", body: { action: "stop" } }))
    expect(res.status).toBe(401)
  })

  it("rejects a forged user_id cookie", async () => {
    const { POST } = await import("@/app/api/background-service/route")
    const res = await POST(req("/api/background-service", { method: "POST", cookies: { user_id: "github_1" }, body: { action: "stop" } }))
    expect(res.status).toBe(401)
  })

  it("rejects signed-in users who are not admins", async () => {
    const { POST } = await import("@/app/api/background-service/route")
    const res = await POST(req("/api/background-service", { method: "POST", cookies: { dq_legacy_session: VALID }, body: { action: "stop" } }))
    expect(res.status).toBe(403)
  })

  it("allows admins", async () => {
    sessionRows.set(VALID, "github_1")
    const { POST } = await import("@/app/api/background-service/route")
    const res = await POST(req("/api/background-service", { method: "POST", cookies: { dq_legacy_session: VALID }, body: { action: "stop" } }))
    expect(res.status).toBe(200)
  })
})

describe("/api/auth/github", () => {
  it("issues a random state and never puts the return URL in it", async () => {
    process.env.GITHUB_CLIENT_ID = "cid"
    const { GET } = await import("@/app/api/auth/github/route")
    const res = await GET(req("/api/auth/github?returnUrl=https://evil.com"))
    const location = new URL(res.headers.get("location")!)
    expect(location.host).toBe("github.com")
    const state = location.searchParams.get("state")!
    expect(state).not.toContain("evil")
    const cookie = res.cookies.get("dq_oauth")!.value
    expect(cookie.startsWith(state + ".")).toBe(true)
    expect(Buffer.from(cookie.split(".")[1], "base64url").toString()).toBe("/")
  })
})

describe("/api/auth/github/callback", () => {
  it("rejects a callback whose state doesn't match the cookie", async () => {
    const { GET } = await import("@/app/api/auth/github/callback/route")
    const res = await GET(req("/api/auth/github/callback?code=x&state=attacker", { cookies: { dq_oauth: "real.Lw" } }))
    expect(res.headers.get("location")).toContain("error=oauth_state_mismatch")
  })

  it("rejects a callback with no state cookie", async () => {
    const { GET } = await import("@/app/api/auth/github/callback/route")
    const res = await GET(req("/api/auth/github/callback?code=x&state=/dashboard"))
    expect(res.headers.get("location")).toContain("error=oauth_state_mismatch")
  })
})
