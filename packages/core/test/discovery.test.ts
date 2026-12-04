import { describe, expect, it } from "vitest"
import { difficultyFromLabels, githubOrgFromUrls, hasBountyLabel, parseBounty, slugify, splitDateWindow } from "../src"

describe("parseBounty", () => {
  it("reads Algora's label", () => {
    expect(parseBounty([{ text: "💎 Bounty", kind: "label" }, { text: "$250", kind: "label" }])).toEqual({ amountCents: 25000, currency: "USD", confidence: 0.9 })
  })

  it("reads amounts with thousands separators and k suffixes", () => {
    expect(parseBounty([{ text: "Bounty: $1,500", kind: "title" }])?.amountCents).toBe(150000)
    expect(parseBounty([{ text: "reward 1.5k USDC", kind: "comment" }])).toMatchObject({ amountCents: 150000, currency: "USD" })
    expect(parseBounty([{ text: "€300 bounty", kind: "title" }])).toMatchObject({ amountCents: 30000, currency: "EUR" })
    expect(parseBounty([{ text: "EUR 40", kind: "label" }])).toMatchObject({ amountCents: 4000, currency: "EUR" })
  })

  it("trusts bounty wording, and agreement between sources", () => {
    const bare = parseBounty([{ text: "Costs $20 per month", kind: "title" }])!
    const worded = parseBounty([{ text: "[Bounty $20] Fix it", kind: "title" }])!
    expect(bare.confidence).toBeLessThan(worded.confidence)
    const agreed = parseBounty([
      { text: "$20", kind: "label" },
      { text: "A $20 bounty has been added (algora)", kind: "comment" },
    ])!
    expect(agreed.confidence).toBe(1)
  })

  it("prefers the platform figure", () => {
    expect(parseBounty([{ text: "$10 bounty", kind: "title" }, { text: "USD 50", kind: "platform" }])?.amountCents).toBe(5000)
  })

  it("ignores text without an amount and absurd values", () => {
    expect(parseBounty([{ text: "good first issue", kind: "label" }])).toBeNull()
    expect(parseBounty([{ text: "$99999999", kind: "title" }])).toBeNull()
  })

  it("spots bounty labels without amounts", () => {
    expect(hasBountyLabel(["💎 Bounty"])).toBe(true)
    expect(hasBountyLabel(["bug"])).toBe(false)
  })
})

describe("discovery helpers", () => {
  it("maps labels to difficulty", () => {
    expect(difficultyFromLabels(["good first issue"])).toBe("beginner")
    expect(difficultyFromLabels(["help wanted"])).toBe("intermediate")
    expect(difficultyFromLabels(["bug"])).toBeNull()
  })

  it("slugs org names", () => {
    expect(slugify("52°North Initiative for Geospatial Open Source Software GmbH")).toBe("52-north-initiative-for-geospatial-open-source-software-gmbh")
    expect(slugify("Café & Co.")).toBe("cafe-co")
  })

  it("finds a GitHub org only on github.com", () => {
    expect(githubOrgFromUrls(["https://example.org", "https://github.com/numpy/numpy"])).toBe("numpy")
    expect(githubOrgFromUrls(["https://numpy.org"])).toBeNull()
    expect(githubOrgFromUrls(["https://github.com/orgs/foo"])).toBeNull()
  })

  it("halves date windows", () => {
    expect(splitDateWindow("2020-01-01", "2020-01-31")).toEqual([
      ["2020-01-01", "2020-01-16"],
      ["2020-01-17", "2020-01-31"],
    ])
    expect(splitDateWindow("2020-01-01", "2020-01-02")).toBeNull()
  })
})
