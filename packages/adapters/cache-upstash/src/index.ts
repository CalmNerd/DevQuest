import type { Cache, CacheSetOptions } from "@devquest/ports"

/** Cache on Upstash Redis over its REST API (works from serverless and long-lived processes). */
export class UpstashCache implements Cache {
  constructor(private readonly opts: { url: string; token: string; prefix?: string; fetch?: typeof fetch }) {}

  private k(key: string) {
    return `${this.opts.prefix ?? "dq:"}${key}`
  }

  private async command<T>(...args: (string | number)[]): Promise<T> {
    const res = await (this.opts.fetch ?? fetch)(this.opts.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.opts.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    })
    const body = (await res.json()) as { result?: T; error?: string }
    if (!res.ok || body.error) throw new Error(`Upstash ${String(args[0])} failed: ${body.error ?? res.status}`)
    return body.result as T
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.command<string | null>("GET", this.k(key))
    return raw === null ? null : (JSON.parse(raw) as T)
  }

  async set<T>(key: string, value: T, opts: CacheSetOptions = {}): Promise<void> {
    const args: (string | number)[] = ["SET", this.k(key), JSON.stringify(value)]
    if (opts.ttlSeconds) args.push("EX", opts.ttlSeconds)
    await this.command(...args)
    for (const tag of opts.tags ?? []) await this.command("SADD", this.k(`tag:${tag}`), this.k(key))
  }

  async delete(key: string): Promise<void> {
    await this.command("DEL", this.k(key))
  }

  async invalidateTag(tag: string): Promise<void> {
    const members = await this.command<string[]>("SMEMBERS", this.k(`tag:${tag}`))
    if (members.length) await this.command("DEL", ...members)
    await this.command("DEL", this.k(`tag:${tag}`))
  }
}
