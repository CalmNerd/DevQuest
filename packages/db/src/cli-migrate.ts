import { createPool } from "./client"
import { runMigrations } from "./migrate"

const url = process.env.DATABASE_URL
if (!url) {
  console.error("DATABASE_URL is required")
  process.exit(1)
}
const pool = createPool(url, 1)
runMigrations(pool)
  .then(() => console.log("Migrations applied"))
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => pool.end())
