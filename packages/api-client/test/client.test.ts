import { describe, expect, it, vi } from "vitest"
import { ApiError, createApiClient } from "../src/index"

describe("api client", () => {
  it("builds the URL from the contract and validates the response", async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ features: [{ key: "profile", enabled: true }] }), { status: 200 }))
    const api = createApiClient({ baseUrl: "http://api.local", prefix: "/v1", sessionId: "sid", fetch: fetchMock as typeof fetch })
    const res = await api.call("features")
    expect(res.features[0].key).toBe("profile")
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("http://api.local/v1/features")
    expect((init.headers as Record<string, string>).Authorization).toBe("Session sid")
  })

  it("encodes params and query", async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ days: [] }), { status: 200 }))
    const api = createApiClient({ baseUrl: "", fetch: fetchMock as typeof fetch })
    await api.call("userContributions", { params: { login: "octo cat" }, query: { from: "2026-01-01", to: "2026-12-31" } })
    expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/users/octo%20cat/contributions?from=2026-01-01&to=2026-12-31")
  })

  it("throws typed errors", async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ error: { code: "needs_reauth", message: "sign in again" } }), { status: 401 }))
    const api = createApiClient({ baseUrl: "", fetch: fetchMock as typeof fetch })
    await expect(api.call("me")).rejects.toMatchObject({ code: "needs_reauth", status: 401 })
    await expect(api.call("me")).rejects.toBeInstanceOf(ApiError)
  })
})
