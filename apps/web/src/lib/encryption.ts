import crypto from 'crypto'

/**
 * Token encryption for GitHub access tokens stored in the database.
 *
 * Current format (v2): AES-256-GCM with a random 12-byte nonce per value.
 *   v2:<iv base64url>:<auth tag base64url>:<ciphertext base64url>
 *
 * Legacy format (v1, read-only): AES-256-CBC without integrity, `iv:ciphertext` in hex.
 * Legacy values are only readable while LEGACY_ENCRYPTION_KEY is set, so they can be
 * re-encrypted with `npm run security:reencrypt-tokens`.
 *
 * There is no fallback key: the app refuses to encrypt or decrypt without ENCRYPTION_KEY.
 */

const GCM_ALGORITHM = 'aes-256-gcm'
const CBC_ALGORITHM = 'aes-256-cbc'
const KEY_LENGTH = 32
const GCM_IV_LENGTH = 12
const V2_PREFIX = 'v2:'

export class EncryptionConfigError extends Error {}

function parseKey(raw: string, name: string): Buffer {
  const value = raw.trim()
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex')
  throw new EncryptionConfigError(
    `${name} must be 32 bytes encoded as 64 hex characters (generate one with: openssl rand -hex 32)`,
  )
}

/** The legacy CBC code derived non-hex keys with scrypt; keep that derivation for reading old rows only. */
function parseLegacyKey(raw: string): Buffer {
  const value = raw.trim()
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex')
  return crypto.scryptSync(value, 'devquest-salt', KEY_LENGTH)
}

function b64url(buf: Buffer): string {
  return buf.toString('base64url')
}

export class TokenEncryption {
  private currentKey(): Buffer {
    const raw = process.env.ENCRYPTION_KEY
    if (!raw) {
      throw new EncryptionConfigError('ENCRYPTION_KEY is not set; refusing to handle GitHub tokens')
    }
    return parseKey(raw, 'ENCRYPTION_KEY')
  }

  private legacyKey(): Buffer | null {
    const raw = process.env.LEGACY_ENCRYPTION_KEY
    return raw ? parseLegacyKey(raw) : null
  }

  encryptToken(token: string): string {
    if (!token) throw new Error('Token cannot be empty')
    const key = this.currentKey()
    const iv = crypto.randomBytes(GCM_IV_LENGTH)
    const cipher = crypto.createCipheriv(GCM_ALGORITHM, key, iv)
    const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return `${V2_PREFIX}${b64url(iv)}:${b64url(tag)}:${b64url(ciphertext)}`
  }

  decryptToken(encrypted: string): string {
    if (!encrypted) throw new Error('Encrypted token cannot be empty')
    if (this.isV2(encrypted)) return this.decryptV2(encrypted)
    if (this.isLegacy(encrypted)) return this.decryptLegacy(encrypted)
    throw new Error('Unrecognised encrypted token format')
  }

  /** True for any value this class wrote, current or legacy. */
  isEncrypted(value: string | null | undefined): boolean {
    if (!value) return false
    return this.isV2(value) || this.isLegacy(value)
  }

  /** True when the value should be rewritten with the current key and format. */
  needsReencryption(value: string): boolean {
    return !this.isV2(value)
  }

  /**
   * Decrypts a stored token, returning null instead of throwing when the value can't be
   * read (wrong key, tampered ciphertext, unknown format). Callers must treat null as
   * "this user needs to sign in again", never fall back to another token.
   */
  safeDecryptToken(value: string | null | undefined): string | null {
    if (!value) return null
    try {
      return this.decryptToken(value)
    } catch (error) {
      if (error instanceof EncryptionConfigError) throw error
      console.error('Stored GitHub token could not be decrypted; the user must sign in again')
      return null
    }
  }

  private isV2(value: string): boolean {
    return value.startsWith(V2_PREFIX) && value.split(':').length === 4
  }

  private isLegacy(value: string): boolean {
    const parts = value.split(':')
    return parts.length === 2 && /^[0-9a-f]{32}$/.test(parts[0]) && /^[0-9a-f]+$/.test(parts[1])
  }

  private decryptV2(value: string): string {
    const [, ivPart, tagPart, dataPart] = value.split(':')
    const iv = Buffer.from(ivPart, 'base64url')
    const tag = Buffer.from(tagPart, 'base64url')
    if (iv.length !== GCM_IV_LENGTH || tag.length !== 16) throw new Error('Malformed encrypted token')
    const decipher = crypto.createDecipheriv(GCM_ALGORITHM, this.currentKey(), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8')
  }

  private decryptLegacy(value: string): string {
    const key = this.legacyKey()
    if (!key) throw new Error('Legacy encrypted token found but LEGACY_ENCRYPTION_KEY is not set')
    const [ivHex, dataHex] = value.split(':')
    const decipher = crypto.createDecipheriv(CBC_ALGORITHM, key, Buffer.from(ivHex, 'hex'))
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8')
  }
}

export const tokenEncryption = new TokenEncryption()
export default tokenEncryption
