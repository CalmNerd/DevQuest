/**
 * Ports whose first adapters arrive in later phases. The interfaces are fixed now so
 * feature code written in phase 2+ can depend on them.
 */

export interface Realtime {
  publish(room: string, event: string, data: unknown): Promise<void>
  presence(room: string): Promise<string[]>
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
