import crypto from "node:crypto"

/**
 * AES-256-GCM with a random 12-byte nonce per value. The key version is stored next to
 * each row, so keys rotate without downtime: add a new key first in TOKEN_KEYS, and the
 * github.refresh-tokens job re-encrypts rows as it touches them.
 */
export interface TokenKey {
  version: number
  key: string // 64 hex
}

export class TokenCipher {
  private readonly keys: Map<number, Buffer>
  readonly currentVersion: number

  constructor(keys: TokenKey[]) {
    if (keys.length === 0) throw new Error("TokenCipher needs at least one key")
    this.keys = new Map(keys.map((k) => [k.version, Buffer.from(k.key, "hex")]))
    for (const buf of this.keys.values()) if (buf.length !== 32) throw new Error("Token keys must be 32 bytes")
    this.currentVersion = keys[0].version
  }

  encrypt(plain: string): { value: string; keyVersion: number } {
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv("aes-256-gcm", this.keys.get(this.currentVersion)!, iv)
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
    const value = [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".")
    return { value, keyVersion: this.currentVersion }
  }

  decrypt(value: string, keyVersion: number): string {
    const key = this.keys.get(keyVersion)
    if (!key) throw new Error(`No token key with version ${keyVersion}`)
    const [iv, tag, data] = value.split(".").map((p) => Buffer.from(p, "base64url"))
    if (!iv || !tag || !data || iv.length !== 12 || tag.length !== 16) throw new Error("Malformed encrypted token")
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")
  }
}

/**
 * Reads tokens written by the old app (phase 0 format "v2:<iv>:<tag>:<data>", AES-256-GCM,
 * base64url), for the one-time backfill into github_accounts.
 */
export function decryptLegacyToken(value: string, legacyKeyHex: string): string {
  const parts = value.split(":")
  if (parts.length !== 4 || parts[0] !== "v2") throw new Error("Unsupported legacy token format")
  const [iv, tag, data] = parts.slice(1).map((p) => Buffer.from(p, "base64url"))
  const decipher = crypto.createDecipheriv("aes-256-gcm", Buffer.from(legacyKeyHex, "hex"), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")
}
