import { ApiError } from "./errors"

/** Opaque offset cursors (base64url). Lists here are bounded, so offsets are fine. */
export const encodeCursor = (offset: number) => Buffer.from(String(offset)).toString("base64url")
export const decodeCursor = (cursor?: string) => {
  if (!cursor) return 0
  const n = Number(Buffer.from(cursor, "base64url").toString())
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000) throw new ApiError(400, "bad_request", "Invalid cursor")
  return n
}
