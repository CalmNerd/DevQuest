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

vi.mock("@/services/external", () => ({ githubTrendingScraperService: { clearCache: vi.fn() } }))

describe("admin-only legacy routes", () => {
  it("rejects anonymous callers", async () => {
    const { DELETE } = await import("@/app/api/trending/repos/route")
    const res = await DELETE(req("/api/trending/repos", { method: "DELETE" }))
    expect(res.status).toBe(401)
  })

  it("rejects a forged user_id cookie", async () => {
    const { DELETE } = await import("@/app/api/trending/repos/route")
    const res = await DELETE(req("/api/trending/repos", { method: "DELETE", cookies: { user_id: "github_1" } }))
    expect(res.status).toBe(401)
  })

  it("rejects signed-in users who are not admins", async () => {
    const { DELETE } = await import("@/app/api/trending/repos/route")
    const res = await DELETE(req("/api/trending/repos", { method: "DELETE", cookies: { dq_legacy_session: VALID } }))
    expect(res.status).toBe(403)
  })
})
