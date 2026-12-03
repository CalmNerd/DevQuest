/**
 * Re-encrypts every stored GitHub token with AES-256-GCM under the current ENCRYPTION_KEY.
 *
 * Use after rotating ENCRYPTION_KEY:
 *   1. Move the old key to LEGACY_ENCRYPTION_KEY and set a new ENCRYPTION_KEY (openssl rand -hex 32).
 *   2. Run: npm run security:reencrypt-tokens            (dry run, reports only)
 *           npm run security:reencrypt-tokens -- --apply  (writes the changes)
 *   3. Remove LEGACY_ENCRYPTION_KEY once the report shows nothing left to convert.
 *
 * Tokens that can't be decrypted are cleared, so those users are asked to sign in again
 * instead of the app silently using an unreadable token.
 */
import "./load-env"
import crypto from "node:crypto"
import { eq, isNotNull } from "drizzle-orm"
import { TokenEncryption } from "../src/lib/encryption"

const apply = process.argv.includes("--apply")

/** The old code fell back to this derived key when ENCRYPTION_KEY was unset. */
function decryptWithOldFallbackKey(value: string): string | null {
  try {
    const [ivHex, dataHex] = value.split(":")
    const key = crypto.scryptSync("devquest-fallback-key", "salt", 32)
    const decipher = crypto.createDecipheriv("aes-256-cbc", key, Buffer.from(ivHex, "hex"))
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8")
  } catch {
    return null
  }
}

const looksLikeGitHubToken = (value: string) => /^(gh[opsu]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|[0-9a-f]{40})$/.test(value)

async function main() {
  // Imported after env is loaded: the db module reads DATABASE_URL at import time.
  const { db } = await import("../src/services/database/db-http.service")
  const { users } = await import("../src/lib/schema")
  const enc = new TokenEncryption()

  const rows = await db.select({ id: users.id, username: users.username, token: users.githubToken }).from(users).where(isNotNull(users.githubToken))
  const counts = { current: 0, converted: 0, plaintext: 0, cleared: 0 }

  for (const row of rows) {
    const value = row.token!
    if (!enc.needsReencryption(value)) {
      // Already v2: make sure it opens with the current key.
      if (enc.safeDecryptToken(value) !== null) {
        counts.current++
        continue
      }
    }

    let plain: string | null = null
    if (enc.isEncrypted(value)) {
      plain = enc.safeDecryptToken(value) ?? decryptWithOldFallbackKey(value)
    } else if (looksLikeGitHubToken(value)) {
      plain = value
      counts.plaintext++
    }

    if (plain && looksLikeGitHubToken(plain)) {
      counts.converted++
      if (apply) await db.update(users).set({ githubToken: enc.encryptToken(plain) }).where(eq(users.id, row.id))
    } else {
      counts.cleared++
      console.warn(`Token for ${row.username ?? row.id} can't be read; it will be cleared and the user must sign in again`)
      if (apply) await db.update(users).set({ githubToken: null }).where(eq(users.id, row.id))
    }
  }

  console.log(`${apply ? "Applied" : "Dry run"}: ${rows.length} tokens checked`, counts)
  if (!apply) console.log("Run again with --apply to write the changes.")
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
