import { existsSync } from "node:fs"

// Load .env.local (then .env) for one-off scripts, without overriding variables already set.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) {
    process.loadEnvFile(file)
  }
}
