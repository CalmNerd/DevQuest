import { describe, expect, it } from "vitest"
import { AlgoraIssueSource } from "../src"

describe("AlgoraIssueSource", () => {
  it("maps active GitHub bounties and follows the cursor", async () => {
    const calls: string[] = []
    const pages: Record<string, unknown> = {
      "": {
        next_cursor: "c2",
        items: [
          { id: "1", status: "active", reward: { amount: 15000, currency: "USD" }, task: { forge: "github", repo_owner: "acme", repo_name: "app", number: 7 }, created_at: "2026-11-01T00:00:00Z" },
          { id: "2", status: "inactive", reward: { amount: 100, currency: "USD" }, task: { forge: "github", repo_owner: "acme", repo_name: "app", number: 8 } },
        ],
      },
      c2: { next_cursor: null, items: [{ id: "3", status: "active", reward: { amount: 5000, currency: "usd" }, task: { forge: "github", repo_owner: "acme", repo_name: "lib", number: 1 } }] },
    }
    const fetchImpl = (async (input: URL) => {
      calls.push(input.toString())
      return new Response(JSON.stringify(pages[input.searchParams.get("cursor") ?? ""]), { status: 200 })
    }) as unknown as typeof fetch
    const issues = await new AlgoraIssueSource({ orgs: ["acme"], fetch: fetchImpl }).fetch({ limit: 50 })
    expect(calls).toHaveLength(2)
    expect(calls[0]).toBe("https://console.algora.io/api/orgs/acme/bounties?limit=100")
    expect(issues.map((i) => [i.repoFullName, i.number, i.bounty?.amountCents, i.bounty?.currency])).toEqual([
      ["acme/app", 7, 15000, "USD"],
      ["acme/lib", 1, 5000, "USD"],
    ])
    expect(issues[0].url).toBe("https://github.com/acme/app/issues/7")
  })

  it("fails loudly on HTTP errors so source_health records it", async () => {
    const fetchImpl = (async () => new Response("no", { status: 503 })) as unknown as typeof fetch
    await expect(new AlgoraIssueSource({ orgs: ["acme"], fetch: fetchImpl }).fetch({ limit: 5 })).rejects.toThrow("HTTP 503")
  })
})
