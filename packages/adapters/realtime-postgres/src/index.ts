import pg from "pg"
import type { Realtime, RealtimeEvent } from "@devquest/ports"

/**
 * Realtime over Postgres LISTEN/NOTIFY: no new infrastructure, and every API and worker
 * process sees every event. One dedicated connection listens on a single channel; rooms
 * are filtered in-process. NOTIFY payloads are capped at 8 kB, so events carry small
 * state deltas and clients fetch anything bigger.
 */
const CHANNEL = "dq_realtime"
const MAX_PAYLOAD = 7900

export class PostgresRealtime implements Realtime {
  private listener: pg.Client | null = null
  private connecting: Promise<pg.Client> | null = null
  private readonly handlers = new Map<string, Set<{ fn: (e: RealtimeEvent) => void; member?: string }>>()

  constructor(private readonly opts: { connectionString: string; pool: pg.Pool; log?: Pick<Console, "warn"> }) {}

  private async listen(): Promise<pg.Client> {
    if (this.listener) return this.listener
    this.connecting ??= (async () => {
      const client = new pg.Client({ connectionString: this.opts.connectionString })
      await client.connect()
      client.on("notification", (msg) => {
        if (msg.channel !== CHANNEL || !msg.payload) return
        try {
          const e = JSON.parse(msg.payload) as RealtimeEvent
          for (const h of this.handlers.get(e.room) ?? []) h.fn(e)
        } catch (error) {
          this.opts.log?.warn(`realtime: bad payload ${String(error)}`)
        }
      })
      client.on("error", (error) => {
        this.opts.log?.warn(`realtime listener error: ${error.message}`)
        this.listener = null
        this.connecting = null
      })
      await client.query(`LISTEN ${CHANNEL}`)
      this.listener = client
      return client
    })()
    return this.connecting
  }

  async publish(room: string, event: string, data: unknown) {
    const payload = JSON.stringify({ room, event, data })
    if (payload.length > MAX_PAYLOAD) throw new Error(`Realtime payload for ${room}/${event} is ${payload.length} bytes; send less`)
    await this.opts.pool.query("select pg_notify($1, $2)", [CHANNEL, payload])
  }

  async subscribe(room: string, fn: (e: RealtimeEvent) => void, member?: string) {
    await this.listen()
    const entry = { fn, member }
    if (!this.handlers.has(room)) this.handlers.set(room, new Set())
    this.handlers.get(room)!.add(entry)
    return async () => {
      const set = this.handlers.get(room)
      set?.delete(entry)
      if (set && !set.size) this.handlers.delete(room)
    }
  }

  async presence(room: string) {
    return [...new Set([...(this.handlers.get(room) ?? [])].map((h) => h.member).filter((m): m is string => !!m))]
  }

  async close() {
    this.handlers.clear()
    const l = this.listener
    this.listener = null
    this.connecting = null
    await l?.end().catch(() => {})
  }
}
