import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@devquest/api-client"

/**
 * Routes that change state ask the API who is signed in (the web app has no database).
 * The API client is mocked here; `who` is what /v1/me answers.
 */
let who: { role: "user" | "admin" } | null = null
vi.mock("server-only", () => ({}))
vi.mock("@/lib/api/server", () => ({
  serverApi: () => ({
    call: vi.fn(async () => {
      if (!who) throw new ApiError(401, { code: "unauthenticated", message: "Sign in required" })
      return { user: { login: "someone", ...who } }
    }),
  }),
}))
vi.mock("@/services/external", () => ({ githubTrendingScraperService: { clearCache: vi.fn() } }))

beforeEach(() => {
  who = null
})

describe("admin-only scraper routes", () => {
  it("rejects anonymous callers", async () => {
    const { DELETE } = await import("@/app/api/trending/repos/route")
    expect((await DELETE()).status).toBe(401)
  })

  it("rejects signed-in users who are not admins", async () => {
    who = { role: "user" }
    const { DELETE } = await import("@/app/api/trending/repos/route")
    expect((await DELETE()).status).toBe(403)
  })

  it("lets admins clear the cache", async () => {
    who = { role: "admin" }
    const { DELETE } = await import("@/app/api/trending/repos/route")
    expect((await DELETE()).status).toBe(200)
  })

  it("loads without DATABASE_URL (the old routes crashed on import)", async () => {
    delete process.env.DATABASE_URL
    const mod = await import("@/app/api/github-achievements/[username]/route")
    expect(typeof mod.GET).toBe("function")
  })
})
