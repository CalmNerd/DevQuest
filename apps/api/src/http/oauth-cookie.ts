import crypto from "node:crypto"

/** Short-lived OAuth cookie: `<state>.<base64url(return path)>.<hmac>`, signed with SESSION_SECRET. */
export function signOAuthCookie(secret: string, state: string, returnPath: string): string {
  const body = `${state}.${Buffer.from(returnPath).toString("base64url")}`
  const mac = crypto.createHmac("sha256", secret).update(body).digest("base64url")
  return `${body}.${mac}`
}

export function verifyOAuthCookie(secret: string, value: string | undefined): { state: string; returnPath: string } | null {
  if (!value) return null
  const parts = value.split(".")
  if (parts.length !== 3) return null
  const [state, ret, mac] = parts
  const expected = crypto.createHmac("sha256", secret).update(`${state}.${ret}`).digest("base64url")
  const a = Buffer.from(mac)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  return { state, returnPath: Buffer.from(ret, "base64url").toString("utf8") }
}

export function safeEqual(a: string, b: string | null | undefined): boolean {
  if (!b) return false
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}
