import { defineConfig } from "vitest/config"
import path from "node:path"

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    env: {
      // Never a real database: these tests must not reach the network.
      DATABASE_URL: "postgresql://test:test@127.0.0.1:1/devquest_test",
      ENCRYPTION_KEY: "0".repeat(64),
    },
  },
})
