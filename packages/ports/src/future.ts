/**
 * Ports whose first adapters arrive in later phases (Realtime has its adapters as of phase 4). The interfaces are fixed now so
 * feature code written in phase 2+ can depend on them.
 */

/**
 * Realtime fan-out for duels (phase 4). The API publishes; clients receive events through
 * the API's server-sent-events stream, which subscribes per room. Adapters must deliver
 * across processes (the worker publishes round timeouts).
 */
export interface RealtimeEvent {
  room: string
  event: string
  data: unknown
}

export interface Realtime {
  publish(room: string, event: string, data: unknown): Promise<void>
  /** Returns an unsubscribe function. */
  subscribe(room: string, handler: (e: RealtimeEvent) => void, member?: string): Promise<() => Promise<void>>
  /** Members currently subscribed to a room (best effort, this process's view for single-node adapters). */
  presence(room: string): Promise<string[]>
  close?(): Promise<void>
}

export interface SearchIndex<Doc> {
  upsert(docs: Doc[]): Promise<void>
  remove(ids: string[]): Promise<void>
  search(query: string, opts: { filters?: Record<string, unknown>; limit: number; cursor?: string }): Promise<{ hits: Doc[]; nextCursor: string | null }>
}

export interface BlobStore {
  put(key: string, body: Uint8Array | string, contentType: string): Promise<void>
  get(key: string): Promise<Uint8Array | null>
  url(key: string): string
}

export interface Mailer {
  send(message: { to: string; subject: string; html: string; text?: string }): Promise<void>
}
