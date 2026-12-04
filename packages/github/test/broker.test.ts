import { describe, expect, it, vi } from "vitest"
import { NeedsReauthError, TokenBroker, TokenCipher, type TokenStore } from "../src/index"

const cipher = new TokenCipher([{ version: 2, key: "b".repeat(64) }, { version: 1, key: "a".repeat(64) }])

function memoryStore(): TokenStore & { rows: Map<string, any>; reauth: string[] } {
  const rows = new Map<string, any>()
  const reauth: string[] = []
  return {
    rows,
    reauth,
    load: async (id) => rows.get(id) ?? null,
    save: async (id, enc) => void rows.set(id, { ...(rows.get(id) ?? {}), ...enc, status: "active" }),
    markNeedsReauth: async (id) => {
      reauth.push(id)
      rows.set(id, { ...rows.get(id), status: "needs_reauth" })
    },
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })
}

describe("TokenCipher", () => {
  it("encrypts with the first key and decrypts older versions", () => {
    const old = new TokenCipher([{ version: 1, key: "a".repeat(64) }]).encrypt("gho_old")
    expect(old.keyVersion).toBe(1)
    expect(cipher.decrypt(old.value, 1)).toBe("gho_old")
    const fresh = cipher.encrypt("gho_new")
    expect(fresh.keyVersion).toBe(2)
    expect(cipher.decrypt(fresh.value, 2)).toBe("gho_new")
  })

  it("detects tampering", () => {
    const { value } = cipher.encrypt("gho_x")
    const parts = value.split(".")
    parts[2] = Buffer.from("tampered").toString("base64url")
    expect(() => cipher.decrypt(parts.join("."), 2)).toThrow()
  })
})

describe("TokenBroker", () => {
  const oauth = { clientId: "id", clientSecret: "secret" }

  it("uses the user's own token", async () => {
    const store = memoryStore()
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("authorization")).toBe("token gho_user")
      return json(200, { login: "octo" }, { "x-ratelimit-remaining": "4999", "x-ratelimit-limit": "5000" })
    })
    const budget = vi.fn()
    const broker = new TokenBroker({ cipher, store, oauth, fetch: fetchMock as typeof fetch, onBudget: budget })
    await broker.storeTokens("u1", { accessToken: "gho_user", refreshToken: null, expiresAt: null, refreshExpiresAt: null })
    const gh = await broker.githubFor({ kind: "user", userId: "u1" })
    const res = await gh.request("GET /user")
    expect(res.data).toEqual({ login: "octo" })
    expect(budget).toHaveBeenCalledWith(expect.objectContaining({ tokenClass: "user", remaining: 4999 }))
  })

  it("marks needs_reauth on 401 and never falls back", async () => {
    const store = memoryStore()
    const fetchMock = vi.fn(async () => json(401, { message: "Bad credentials" }))
    const broker = new TokenBroker({ cipher, store, oauth, fetch: fetchMock as typeof fetch })
    await broker.storeTokens("u1", { accessToken: "gho_dead", refreshToken: null, expiresAt: null, refreshExpiresAt: null })
    const gh = await broker.githubFor({ kind: "user", userId: "u1" })
    await expect(gh.request("GET /user")).rejects.toBeInstanceOf(NeedsReauthError)
    expect(store.reauth).toEqual(["u1"])
    await expect(broker.githubFor({ kind: "user", userId: "u1" })).rejects.toBeInstanceOf(NeedsReauthError)
  })

  it("refreshes a token close to expiry", async () => {
    const store = memoryStore()
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes("login/oauth/access_token")) {
        return json(200, { access_token: "gho_new", refresh_token: "ghr_new", expires_in: 28800, refresh_token_expires_in: 15897600 })
      }
      return json(200, {})
    })
    const broker = new TokenBroker({ cipher, store, oauth, fetch: fetchMock as typeof fetch })
    await broker.storeTokens("u1", { accessToken: "gho_old", refreshToken: "ghr_old", expiresAt: new Date(Date.now() + 60_000), refreshExpiresAt: new Date(Date.now() + 86_400_000) })
    expect(await broker.refreshIfNeeded("u1")).toBe(true)
    const row = store.rows.get("u1")
    expect(cipher.decrypt(row.accessTokenEnc, row.keyVersion)).toBe("gho_new")
    expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now() + 7 * 3600_000)
  })

  it("re-encrypts rows still on an old key without calling GitHub", async () => {
    const store = memoryStore()
    const oldCipher = new TokenCipher([{ version: 1, key: "a".repeat(64) }])
    store.rows.set("u1", { accessTokenEnc: oldCipher.encrypt("gho_x").value, refreshTokenEnc: null, expiresAt: null, refreshExpiresAt: null, keyVersion: 1, status: "active" })
    const fetchMock = vi.fn()
    const broker = new TokenBroker({ cipher, store, oauth, fetch: fetchMock as typeof fetch })
    expect(await broker.refreshIfNeeded("u1")).toBe(true)
    expect(store.rows.get("u1").keyVersion).toBe(2)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("marks needs_reauth when refresh fails", async () => {
    const store = memoryStore()
    const fetchMock = vi.fn(async () => json(200, { error: "bad_refresh_token" }))
    const broker = new TokenBroker({ cipher, store, oauth, fetch: fetchMock as typeof fetch })
    await broker.storeTokens("u1", { accessToken: "gho_old", refreshToken: "ghr_old", expiresAt: new Date(Date.now() + 1000), refreshExpiresAt: new Date(Date.now() + 86_400_000) })
    expect(await broker.refreshIfNeeded("u1")).toBe(false)
    expect(store.reauth).toEqual(["u1"])
  })

  it("falls back to GITHUB_TOKEN for public data when there are no App installations, spending the fullest token", async () => {
    const seen: string[] = []
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("authorization") ?? ""
      seen.push(auth)
      return json(200, {}, { "x-ratelimit-remaining": auth.includes("ghp_a") ? "10" : "4000", "x-ratelimit-limit": "5000" })
    })
    const broker = new TokenBroker({ cipher, store: memoryStore(), oauth, fetch: fetchMock as typeof fetch, publicTokens: ["ghp_a", "ghp_b"] })
    await (await broker.githubFor({ kind: "app-public" })).request("GET /rate_limit")
    await (await broker.githubFor({ kind: "app-public" })).request("GET /rate_limit")
    await (await broker.githubFor({ kind: "app-public" })).request("GET /rate_limit")
    expect(seen[0]).toContain("ghp_a")
    expect(seen[1]).toContain("ghp_b")
    // ghp_a reported 10 left, ghp_b 4000: keep using ghp_b.
    expect(seen[2]).toContain("ghp_b")
  })

  it("says what to configure when there is no public token at all", async () => {
    const broker = new TokenBroker({ cipher, store: memoryStore(), oauth })
    await expect(broker.githubFor({ kind: "app-public" })).rejects.toThrow(/GITHUB_TOKEN/)
  })
})
