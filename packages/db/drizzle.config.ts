import { defineConfig } from "drizzle-kit"

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  schemaFilter: ["dq"],
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgresql://localhost/devquest" },
  migrations: { schema: "dq", table: "__migrations" },
})
