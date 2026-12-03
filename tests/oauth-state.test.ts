import { describe, expect, it } from "vitest"
import { decodeOAuthCookie, encodeOAuthCookie, newOAuthState, statesMatch } from "@/lib/security/oauth-state"

describe("OAuth state", () => {
  it("is random and round-trips through the cookie", () => {
    const s = newOAuthState()
    expect(s).not.toBe(newOAuthState())
    expect(s.length).toBeGreaterThanOrEqual(43)
    expect(decodeOAuthCookie(encodeOAuthCookie(s, "/dashboard?x=1"))).toEqual({ state: s, returnPath: "/dashboard?x=1" })
  })

  it("only matches the exact state", () => {
    const s = newOAuthState()
    expect(statesMatch(s, s)).toBe(true)
    expect(statesMatch(s, s.slice(1))).toBe(false)
    expect(statesMatch(s, null)).toBe(false)
    expect(statesMatch(s, "/")).toBe(false)
  })

  it("rejects malformed cookies", () => {
    expect(decodeOAuthCookie(undefined)).toBeNull()
    expect(decodeOAuthCookie("nodot")).toBeNull()
  })
})
