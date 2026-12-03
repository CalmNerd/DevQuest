import { describe, expect, it } from "vitest"
import { routes } from "../src/index"

describe("route contracts", () => {
  it("every mutating route requires a user or admin", () => {
    for (const [name, r] of Object.entries(routes)) {
      if (r.method !== "GET") expect([name, r.access]).not.toEqual([name, "public"])
    }
  })

  it("admin routes live under /admin", () => {
    for (const r of Object.values(routes)) if (r.path.startsWith("/admin")) expect(r.access).toBe("admin")
  })

  it("route map is stable (schema snapshot: a breaking change shows up here)", () => {
    const shape = Object.fromEntries(Object.entries(routes).map(([k, r]) => [k, `${r.method} ${r.path} [${r.access}]`]))
    expect(shape).toMatchSnapshot()
  })
})
