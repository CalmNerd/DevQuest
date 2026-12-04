import { afterEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { githubAccounts, users } from "@devquest/db"
import { cookieHeader, cookiesFrom, fakeFetch, json, setup, TEST_DB, WEB } from "./helpers"
import type { Container } from "../src/composition-root"

const github = fakeFetch(
  (url) => (url.pathname === "/login/oauth/access_token" ? json({ access_token: "ghu_user", refresh_token: "ghr_user", expires_in: 28800, refresh_token_expires_in: 15897600 }) : undefined),
  (url) => (url.pathname === "/user" ? json({ id: 1, login: "octo", name: "Octo Cat", avatar_url: "https://avatars/1", location: "Earth" }) : undefined),
)

describe.skipIf(!TEST_DB)("auth", () => {
  let c: Container
  afterEach(async () => {
    await c?.pool.end()
  })

  async function signIn() {
    const s = await setup(github)
    c = s.c
    const start = await s.app.request("/v1/auth/github/start?return=/dashboard")
    expect(start.status).toBe(302)
    const location = new URL(start.headers.get("location")!)
    expect(location.host).toBe("github.com")
    expect(location.searchParams.get("redirect_uri")).toBe(`${WEB}/api/v1/auth/github/callback`)
    const state = location.searchParams.get("state")!
    const oauth = cookiesFrom(start)
    const cb = await s.app.request(`/v1/auth/github/callback?code=abc&state=${state}`, { headers: { cookie: cookieHeader(oauth) } })
    return { ...s, cb, session: cookiesFrom(cb).dq_session }
  }

  it("signs in through the GitHub App flow, stores encrypted tokens and queues a sync", async () => {
    const { cb, session, jobs } = await signIn()
    expect(cb.status).toBe(302)
    expect(cb.headers.get("location")).toBe(`${WEB}/dashboard`)
    expect(session).toMatch(/^[\w-]{43}$/)
    expect(cb.headers.getSetCookie().join("\n")).toMatch(/dq_session=.*HttpOnly.*SameSite=Lax/i)

    const [u] = await c.db.select().from(users).where(eq(users.githubId, 1))
    expect(u.login).toBe("octo")
    expect(u.role).toBe("admin")
    const [acct] = await c.db.select().from(githubAccounts).where(eq(githubAccounts.userId, u.id))
    expect(acct.accessTokenEnc).not.toContain("ghu_user")
    expect(c.cipher.decrypt(acct.accessTokenEnc, acct.keyVersion)).toBe("ghu_user")
    expect(acct.expiresAt!.getTime()).toBeGreaterThan(Date.now())
    expect(jobs["queue" as never]).toHaveLength(1)
  })

  it("returns the user from /v1/me with the session cookie or the Session header", async () => {
    const { app, session } = await signIn()
    const viaCookie = await app.request("/v1/me", { headers: { cookie: `dq_session=${session}` } })
    expect(viaCookie.status).toBe(200)
    expect(((await viaCookie.json()) as { user: { login: string } }).user.login).toBe("octo")
    const viaHeader = await app.request("/v1/me", { headers: { authorization: `Session ${session}` } })
    expect(viaHeader.status).toBe(200)
  })

  it("rejects a mismatched state and an off-site return path", async () => {
    const s = await setup(github)
    c = s.c
    const start = await s.app.request("/v1/auth/github/start?return=https://evil.com")
    const cookie = cookieHeader(cookiesFrom(start))
    const bad = await s.app.request(`/v1/auth/github/callback?code=abc&state=forged`, { headers: { cookie } })
    expect(bad.headers.get("location")).toContain("oauth_state_mismatch")
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!
    const ok = await s.app.request(`/v1/auth/github/callback?code=abc&state=${state}`, { headers: { cookie } })
    expect(ok.headers.get("location")).toBe(`${WEB}/me`)
  })

  it("rejects a tampered OAuth cookie", async () => {
    const s = await setup(github)
    c = s.c
    const start = await s.app.request("/v1/auth/github/start")
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!
    const forged = `${state}.${Buffer.from("//evil.com").toString("base64url")}.AAAA`
    const res = await s.app.request(`/v1/auth/github/callback?code=abc&state=${state}`, { headers: { cookie: `dq_oauth=${forged}` } })
    expect(res.headers.get("location")).toContain("oauth_state_mismatch")
  })

  it("gives 401 to unauthenticated and forged sessions", async () => {
    const s = await setup(github)
    c = s.c
    expect((await s.app.request("/v1/me")).status).toBe(401)
    expect((await s.app.request("/v1/me", { headers: { cookie: `dq_session=${"x".repeat(43)}; user_id=github_1` } })).status).toBe(401)
    const body = await (await s.app.request("/v1/me")).json()
    expect(body).toEqual({ error: { code: "unauthenticated", message: "Sign in required" } })
  })

  it("logout deletes the session everywhere", async () => {
    const { app, session } = await signIn()
    const out = await app.request("/v1/auth/logout", { method: "POST", headers: { cookie: `dq_session=${session}`, origin: WEB } })
    expect(out.status).toBe(200)
    expect((await app.request("/v1/me", { headers: { authorization: `Session ${session}` } })).status).toBe(401)
  })

  it("rejects cross-origin mutations (CSRF)", async () => {
    const { app, session } = await signIn()
    const evil = await app.request("/v1/auth/logout", { method: "POST", headers: { cookie: `dq_session=${session}`, origin: "https://evil.com" } })
    expect(evil.status).toBe(403)
    const noOrigin = await app.request("/v1/auth/logout", { method: "POST", headers: { cookie: `dq_session=${session}` } })
    expect(noOrigin.status).toBe(403)
  })

  it("enforces the admin role from the contract", async () => {
    const { app, session } = await signIn()
    await c.db.update(users).set({ role: "user" })
    const res = await app.request("/v1/admin/jobs", { headers: { authorization: `Session ${session}` } })
    expect(res.status).toBe(403)
    await c.db.update(users).set({ role: "admin" })
    expect((await app.request("/v1/admin/jobs", { headers: { authorization: `Session ${session}` } })).status).toBe(200)
  })

  it("requires the proxy secret when one is configured", async () => {
    const s = await setup(github, { PROXY_SECRET: "p".repeat(40) })
    c = s.c
    expect((await s.app.request("/v1/features")).status).toBe(403)
    expect((await s.app.request("/v1/features", { headers: { "x-dq-proxy-secret": "p".repeat(40) } })).status).toBe(200)
    expect((await s.app.request("/healthz")).status).toBe(200)
  })
})
