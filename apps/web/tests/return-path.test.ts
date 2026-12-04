import { describe, expect, it } from "vitest"
import { safeReturnPath } from "@/lib/security/return-path"

describe("safeReturnPath", () => {
  it.each(["/", "/dashboard", "/profile/octocat?tab=stats", "/a#b"])("keeps same-origin path %s", (p) => {
    expect(safeReturnPath(p)).toBe(p)
  })

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "javascript:alert(1)",
    "evil.com",
    "/%0d%0aSet-Cookie:x",
    "/\tevil",
    "",
    null,
    undefined,
  ])("rejects %s", (p) => {
    const out = safeReturnPath(p as string)
    expect(out.startsWith("/")).toBe(true)
    expect(out.startsWith("//")).toBe(false)
    expect(new URL(out, "https://devquest.app").origin).toBe("https://devquest.app")
  })

  it("falls back to / for off-site input", () => {
    expect(safeReturnPath("https://evil.com/x")).toBe("/")
  })
})
