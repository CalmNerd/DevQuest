import crypto from "node:crypto"
import { afterEach, describe, expect, it } from "vitest"
import { EncryptionConfigError, TokenEncryption } from "@/lib/encryption"

const KEY = "0".repeat(64)
const enc = new TokenEncryption()

afterEach(() => {
  process.env.ENCRYPTION_KEY = KEY
  delete process.env.LEGACY_ENCRYPTION_KEY
})

function legacyEncrypt(token: string, keyHex: string) {
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv("aes-256-cbc", Buffer.from(keyHex, "hex"), iv)
  return `${iv.toString("hex")}:${cipher.update(token, "utf8", "hex")}${cipher.final("hex")}`
}

describe("TokenEncryption", () => {
  it("round-trips with AES-GCM and a fresh nonce each time", () => {
    const a = enc.encryptToken("gho_abc")
    const b = enc.encryptToken("gho_abc")
    expect(a).toMatch(/^v2:/)
    expect(a).not.toBe(b)
    expect(enc.decryptToken(a)).toBe("gho_abc")
    expect(enc.needsReencryption(a)).toBe(false)
  })

  it("detects tampering", () => {
    const value = enc.encryptToken("gho_abc")
    const parts = value.split(":")
    const data = Buffer.from(parts[3], "base64url")
    data[0] ^= 1
    parts[3] = data.toString("base64url")
    expect(() => enc.decryptToken(parts.join(":"))).toThrow()
    expect(enc.safeDecryptToken(parts.join(":"))).toBeNull()
  })

  it("refuses to run without a key instead of using a fallback", () => {
    delete process.env.ENCRYPTION_KEY
    expect(() => enc.encryptToken("gho_abc")).toThrow(EncryptionConfigError)
  })

  it("rejects a key that is not 32 bytes of hex", () => {
    process.env.ENCRYPTION_KEY = "short-password"
    expect(() => enc.encryptToken("gho_abc")).toThrow(EncryptionConfigError)
  })

  it("reads legacy CBC values only with LEGACY_ENCRYPTION_KEY", () => {
    const oldKey = "1".repeat(64)
    const legacy = legacyEncrypt("gho_legacy", oldKey)
    expect(enc.isEncrypted(legacy)).toBe(true)
    expect(enc.needsReencryption(legacy)).toBe(true)
    expect(enc.safeDecryptToken(legacy)).toBeNull()
    process.env.LEGACY_ENCRYPTION_KEY = oldKey
    expect(enc.decryptToken(legacy)).toBe("gho_legacy")
  })

  it("does not treat plaintext as a token", () => {
    expect(enc.safeDecryptToken("gho_plaintext")).toBeNull()
  })
})
