/**
 * Deletes every server-side session, signing all users out on every device.
 * Run after a suspected leak: npm run security:revoke-sessions -- --apply
 */
import "./load-env"

async function main() {
  const { db } = await import("../src/services/database/db-http.service")
  const { sessions } = await import("../src/lib/schema")
  if (!process.argv.includes("--apply")) {
    console.log("Dry run: pass --apply to delete all sessions.")
    return
  }
  await db.delete(sessions)
  console.log("All sessions deleted.")
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
