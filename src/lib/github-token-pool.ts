/**
 * GitHub token pool with rotation on rate limit.
 *
 * App-level tokens are read from:
 *   - GITHUB_TOKENS: comma-separated list of tokens (optional)
 *   - GITHUB_TOKEN:  single token (backward compatible; may also be comma-separated)
 *
 * Every server-side GitHub API call should go through `githubFetch`, which:
 *   1. Tries the user's own OAuth token first (when one is given),
 *   2. Then the app tokens, starting from the next one in round-robin order,
 *   3. Skips tokens known to be rate limited until their reset time,
 *   4. On a rate-limit response (429, or 403 with rate-limit headers, or a
 *      GraphQL RATE_LIMITED error), marks that token exhausted and retries
 *      the same request with the next token.
 */

import { tokenEncryption } from "./encryption"

type ExhaustedEntry = { until: number }

// Fallback cooldown when GitHub doesn't tell us when the limit resets.
const DEFAULT_COOLDOWN_MS = 60_000

const exhausted = new Map<string, ExhaustedEntry>()
let cursor = 0

function splitTokens(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
}

/** All configured app tokens, deduplicated, in config order. */
export function getAppTokens(): string[] {
  const tokens = [...splitTokens(process.env.GITHUB_TOKENS), ...splitTokens(process.env.GITHUB_TOKEN)]
  return Array.from(new Set(tokens))
}

/** True when at least one app token is configured. */
export function hasAppToken(): boolean {
  return getAppTokens().length > 0
}

function isExhausted(token: string, now = Date.now()): boolean {
  const entry = exhausted.get(token)
  if (!entry) return false
  if (entry.until <= now) {
    exhausted.delete(token)
    return false
  }
  return true
}

/** Mark a token as rate limited until `untilMs` (epoch ms). */
export function markTokenExhausted(token: string, untilMs?: number): void {
  exhausted.set(token, { until: untilMs ?? Date.now() + DEFAULT_COOLDOWN_MS })
}

/**
 * App tokens to try for one request: available ones in round-robin order,
 * followed by exhausted ones (soonest reset first) as a last resort.
 */
export function getAppTokenOrder(): string[] {
  const tokens = getAppTokens()
  if (tokens.length === 0) return []
  const start = cursor % tokens.length
  cursor = (cursor + 1) % tokens.length
  const rotated = [...tokens.slice(start), ...tokens.slice(0, start)]
  const now = Date.now()
  const available = rotated.filter((t) => !isExhausted(t, now))
  const limited = rotated
    .filter((t) => isExhausted(t, now))
    .sort((a, b) => exhausted.get(a)!.until - exhausted.get(b)!.until)
  return [...available, ...limited]
}

/** Returns an app token for one-off use (e.g. third-party libraries). */
export function getAppToken(): string | undefined {
  return getAppTokenOrder()[0]
}

/** Decrypts a stored user token if needed. Returns undefined if it can't be used. */
export function resolveUserToken(userToken?: string): string | undefined {
  if (!userToken) return undefined
  if (tokenEncryption.isEncrypted(userToken)) {
    try {
      return tokenEncryption.decryptToken(userToken)
    } catch (error) {
      console.warn("Failed to decrypt user token, falling back to app token:", error)
      return undefined
    }
  }
  return userToken
}

/** When the rate limit resets, in epoch ms, from response headers. */
function getResetTime(response: Response): number | undefined {
  const retryAfter = response.headers.get("retry-after")
  if (retryAfter && !Number.isNaN(Number(retryAfter))) {
    return Date.now() + Number(retryAfter) * 1000
  }
  const reset = response.headers.get("x-ratelimit-reset")
  if (reset && !Number.isNaN(Number(reset))) {
    return Number(reset) * 1000
  }
  return undefined
}

/**
 * Whether a response means this token hit a rate limit (primary or secondary).
 * A plain 403 without rate-limit signals is a permission error and is not retried.
 */
export async function isRateLimitResponse(response: Response): Promise<boolean> {
  if (response.status === 429) return true
  if (response.status === 403) {
    if (response.headers.get("x-ratelimit-remaining") === "0") return true
    if (response.headers.get("retry-after")) return true
    try {
      const body = await response.clone().text()
      return /rate limit/i.test(body)
    } catch {
      return false
    }
  }
  // GraphQL reports rate limits as 200 with an error of type RATE_LIMITED
  if (response.ok && response.url.endsWith("/graphql")) {
    try {
      const body = await response.clone().json()
      return Array.isArray(body?.errors) && body.errors.some((e: any) => e?.type === "RATE_LIMITED")
    } catch {
      return false
    }
  }
  return false
}

export class GitHubTokenMissingError extends Error {
  constructor() {
    super(
      "GitHub token is required. Please set GITHUB_TOKEN (or GITHUB_TOKENS, comma-separated) environment variable or provide user token.",
    )
    this.name = "GitHubTokenMissingError"
  }
}

export interface GitHubFetchOptions {
  /** User OAuth token (plain or encrypted). Tried before app tokens. */
  userToken?: string
  /** Set false to skip app tokens (only use the user token). Default true. */
  useAppTokens?: boolean
}

/**
 * fetch() for the GitHub API with token selection and rotation on rate limit.
 * Returns the first non-rate-limited response, or the last response if every
 * token is rate limited.
 */
export async function githubFetch(
  url: string,
  init: RequestInit = {},
  options: GitHubFetchOptions = {},
): Promise<Response> {
  const candidates: string[] = []
  const user = resolveUserToken(options.userToken)
  if (user) candidates.push(user)
  if (options.useAppTokens !== false) {
    for (const t of getAppTokenOrder()) if (!candidates.includes(t)) candidates.push(t)
  }

  if (candidates.length === 0) throw new GitHubTokenMissingError()

  let lastResponse: Response | undefined
  for (let i = 0; i < candidates.length; i++) {
    const token = candidates[i]
    const headers = new Headers(init.headers)
    headers.set("Authorization", `Bearer ${token}`)
    if (!headers.has("Accept")) headers.set("Accept", "application/vnd.github+json")
    if (!headers.has("User-Agent")) headers.set("User-Agent", "DevQuest")

    const response = await fetch(url, { ...init, headers })
    if (!(await isRateLimitResponse(response))) {
      // That was this token's last request for the window: skip it next time.
      if (response.headers.get("x-ratelimit-remaining") === "0") {
        markTokenExhausted(token, getResetTime(response))
      }
      return response
    }

    markTokenExhausted(token, getResetTime(response))
    lastResponse = response
    if (i < candidates.length - 1) {
      console.warn(
        `[GitHub] Token ${i + 1}/${candidates.length} rate limited (status ${response.status}), rotating to next token`,
      )
    }
  }

  console.warn("[GitHub] All tokens are rate limited")
  return lastResponse!
}

/** Test helper: clears rotation state. */
export function __resetTokenPoolForTests(): void {
  exhausted.clear()
  cursor = 0
}
