import { afterEach, describe, expect, it } from "vitest"
import { fakeFetch, json, setup, TEST_DB } from "./helpers"
import type { Container } from "../src/composition-root"
import { SEARCH_LIMITS, searchLimitKey } from "../src/features/github-proxy/routes"

describe.skipIf(!TEST_DB)("GitHub search proxy", () => {
  let c: Container
  afterEach(async () => {
    await c?.pool.end()
  })

  it("searches with the shared token, caches results, and limits signed-out misses", async () => {
    let searches = 0
    const s = await setup(
      fakeFetch((url) => {
        if (url.pathname === "/search/repositories") {
          searches++
          return json({ total_count: 1, incomplete_results: false, items: [{ full_name: "a/b", q: url.searchParams.get("q") }] })
        }
        if (url.pathname === "/search/issues") return json({ message: "Validation Failed" }, 422)
        if (url.pathname === "/repos/a/b") return json({ full_name: "a/b", stargazers_count: 3 })
        return undefined
      }),
      { GITHUB_TOKEN: "ghp_shared" },
    )
    c = s.c
    for (const f of ["repos", "issues"]) await c.flags.set(f, true)

    const res = await s.app.request("/v1/github/search/repositories?q=react%20in:name&sort=stars")
    expect(res.status).toBe(200)
    expect(((await res.json()) as { items: { q: string }[] }).items[0].q).toBe("react in:name")
    await s.app.request("/v1/github/search/repositories?q=react%20in:name&sort=stars")
    expect(searches).toBe(1)

    expect((await s.app.request("/v1/github/search/issues?q=bad")).status).toBe(400)
    expect(((await (await s.app.request("/v1/github/repos/a/b")).json()) as { stargazers_count: number }).stargazers_count).toBe(3)

    // Use up this IP's budget, then a new search is refused but a cached one still answers.
    for (let i = 0; i < SEARCH_LIMITS.anonymous; i++) await c.rateLimiter.consume(searchLimitKey(c, "7.7.7.7"), SEARCH_LIMITS.anonymous, SEARCH_LIMITS.windowSeconds)
    const ip = { "x-forwarded-for": "7.7.7.7" }
    expect((await s.app.request("/v1/github/search/repositories?q=new", { headers: ip })).status).toBe(429)
    expect((await s.app.request("/v1/github/search/repositories?q=react%20in:name&sort=stars", { headers: ip })).status).toBe(200)
  })
})
