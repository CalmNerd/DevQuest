import { z } from "zod"

/**
 * Backend environment, parsed once at boot. The process exits on missing or weak secrets
 * instead of limping along with defaults.
 */

const hex32 = z.string().regex(/^[0-9a-fA-F]{64}$/, "must be 32 bytes as 64 hex characters (openssl rand -hex 32)")

/** TOKEN_KEYS="2:<hex>,1:<hex>" — the first entry encrypts, every entry can decrypt. */
const tokenKeys = z
  .string()
  .min(1, "TOKEN_KEYS is required")
  .transform((raw, ctx) => {
    const entries = raw.split(",").map((s) => s.trim()).filter(Boolean)
    const keys: { version: number; key: string }[] = []
    for (const entry of entries) {
      const [v, k] = entry.split(":")
      const version = Number(v)
      if (!Number.isInteger(version) || version < 1 || !hex32.safeParse(k).success) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `invalid TOKEN_KEYS entry "${v}:…" (expected <version>:<64 hex>)` })
        return z.NEVER
      }
      keys.push({ version, key: k })
    }
    if (new Set(keys.map((k) => k.version)).size !== keys.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "TOKEN_KEYS versions must be unique" })
      return z.NEVER
    }
    return keys
  })

const csvIds = z
  .string()
  .default("")
  .transform((s) => s.split(",").map((x) => x.trim()).filter((x) => /^\d+$/.test(x)))

export const DRIVERS = {
  jobs: ["pgboss", "memory"] as const,
  cache: ["memory", "upstash"] as const,
  flags: ["db", "memory"] as const,
  leaderboard: ["postgres", "memory"] as const,
  realtime: ["postgres", "memory"] as const,
}

export const backendEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

    DATABASE_URL: z.string().url(),

    /** Public origin of the web app, e.g. https://devquest.app. Cookies, redirects and Origin checks use it. */
    WEB_ORIGIN: z.string().url(),
    /** When set, browser traffic must arrive through the web app's proxy carrying this header. */
    PROXY_SECRET: z.string().min(32).optional(),

    SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
    TOKEN_KEYS: tokenKeys,

    GITHUB_APP_CLIENT_ID: z.string().min(1),
    GITHUB_APP_CLIENT_SECRET: z.string().min(1),
    GITHUB_APP_ID: z.string().optional(),
    GITHUB_APP_PRIVATE_KEY: z.string().optional(),
    /** Comma-separated installation ids used for anonymous/public reads. */
    GITHUB_APP_PUBLIC_INSTALLATIONS: csvIds,
    /**
     * Personal access token(s), comma-separated, for public reads (profile lookups, issue and
     * repo crawls) when no App installation is configured. A classic token with no scopes is enough.
     */
    GITHUB_TOKEN: z
      .string()
      .default("")
      .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean)),

    /** GitHub user ids granted users.role = 'admin' when they sign in. */
    ADMIN_GITHUB_IDS: csvIds,

    JOBS_DRIVER: z.enum(DRIVERS.jobs).default("pgboss"),
    CACHE_DRIVER: z.enum(DRIVERS.cache).default("memory"),
    FLAGS_DRIVER: z.enum(DRIVERS.flags).default("db"),
    LEADERBOARD_DRIVER: z.enum(DRIVERS.leaderboard).default("postgres"),
    /** postgres = LISTEN/NOTIFY, so the API and worker processes see each other's events. */
    REALTIME_DRIVER: z.enum(DRIVERS.realtime).default("postgres"),

    UPSTASH_REDIS_REST_URL: z.string().url().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

    /** Phase 1 backfill: read tokens of users from the old schema. Same value as the old app's ENCRYPTION_KEY. */
    LEGACY_ENCRYPTION_KEY: hex32.optional(),

    SENTRY_DSN: z.string().url().optional(),

    /** Algora org handles whose bounties are ingested (comma-separated). */
    ALGORA_ORGS: z
      .string()
      .default("")
      .transform((s) => s.split(",").map((x) => x.trim()).filter((x) => /^[\w.-]{1,64}$/.test(x))),
    /** Folder with gsoc_<year>.json files for gsoc.import-year (the one-time seed and new years). */
    GSOC_DATA_DIR: z.string().default("data/gsoc"),
  })
  .superRefine((env, ctx) => {
    if (env.CACHE_DRIVER === "upstash" && (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["CACHE_DRIVER"], message: "upstash needs UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN" })
    }
    if (env.NODE_ENV === "production") {
      if (!env.WEB_ORIGIN.startsWith("https://")) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["WEB_ORIGIN"], message: "must be https in production" })
      }
      if (env.JOBS_DRIVER === "memory") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["JOBS_DRIVER"], message: "memory driver is for tests only" })
      }
    }
  })

export type BackendEnv = z.infer<typeof backendEnvSchema>

export function parseBackendEnv(source: Record<string, string | undefined> = process.env): BackendEnv {
  const result = backendEnvSchema.safeParse(source)
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".") || "env"}: ${i.message}`)
    throw new Error(`Invalid backend environment:\n${lines.join("\n")}`)
  }
  return result.data
}

/** Parses the env or exits the process with a readable list of problems. */
export function loadBackendEnvOrExit(): BackendEnv {
  try {
    return parseBackendEnv()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
