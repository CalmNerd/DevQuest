import { cacheContract } from "@devquest/ports/testing"
import { UpstashCache } from "../src/index"

const url = process.env.TEST_UPSTASH_URL
const token = process.env.TEST_UPSTASH_TOKEN

if (url && token) {
  cacheContract("upstash", async () => new UpstashCache({ url, token, prefix: "dq-test:" }))
}

/**
 * Without real credentials, run the same contract against a tiny Redis emulator behind
 * the REST protocol, so the adapter's command mapping is still checked in CI.
 */
function fakeUpstash(): typeof fetch {
  const kv = new Map<string, { v: string; exp: number | null }>()
  const sets = new Map<string, Set<string>>()
  const live = (k: string) => {
    const e = kv.get(k)
    if (e && e.exp !== null && e.exp <= Date.now()) kv.delete(k)
    return kv.get(k)
  }
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const [cmd, ...a] = JSON.parse(String(init!.body)) as string[]
    let result: unknown = "OK"
    switch (cmd) {
      case "GET":
        result = live(a[0])?.v ?? null
        break
      case "SET":
        kv.set(a[0], { v: a[1], exp: a[2] === "EX" ? Date.now() + Number(a[3]) * 1000 : null })
        break
      case "DEL":
        for (const k of a) {
          kv.delete(k)
          sets.delete(k)
        }
        result = a.length
        break
      case "SADD":
        if (!sets.has(a[0])) sets.set(a[0], new Set())
        a.slice(1).forEach((m) => sets.get(a[0])!.add(m))
        result = 1
        break
      case "SMEMBERS":
        result = [...(sets.get(a[0]) ?? [])]
        break
    }
    return new Response(JSON.stringify({ result }), { status: 200 })
  }) as typeof fetch
}

cacheContract("upstash (emulated)", async () => new UpstashCache({ url: "https://fake.upstash", token: "t", fetch: fakeUpstash() }))
