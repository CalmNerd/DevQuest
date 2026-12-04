import { Octokit } from "@octokit/core"
import { retry } from "@octokit/plugin-retry"
import { throttling } from "@octokit/plugin-throttling"
import { createAppAuth } from "@octokit/auth-app"
import type { Cache } from "@devquest/ports"
import { TokenCipher } from "./crypto"
import { NeedsReauthError, NoTokenError } from "./errors"
import { refreshUserToken, type GitHubTokenSet, type OAuthAppCredentials } from "./oauth"

export type GitHubContext =
  | { kind: "user"; userId: string }
  | { kind: "installation"; installationId: number }
  | { kind: "app-public" }

/** Storage for encrypted user tokens. Implemented by the API with the database. */
export interface TokenStore {
  load(userId: string): Promise<{
    accessTokenEnc: string
    refreshTokenEnc: string | null
    expiresAt: Date | null
    refreshExpiresAt: Date | null
    keyVersion: number
    status: "active" | "needs_reauth" | "revoked"
  } | null>
  save(userId: string, enc: { accessTokenEnc: string; refreshTokenEnc: string | null; expiresAt: Date | null; refreshExpiresAt: Date | null; keyVersion: number }): Promise<void>
  markNeedsReauth(userId: string): Promise<void>
}

type TokenClass = "user" | "installation" | "pat"

export interface BudgetObserver {
  (sample: { tokenClass: TokenClass; remaining: number; limit: number; resource: string }): void
}

export interface BrokerOptions {
  cipher: TokenCipher
  store: TokenStore
  oauth: OAuthAppCredentials
  cache?: Cache
  app?: { appId: string; privateKey: string; publicInstallations: number[] }
  /**
   * Personal access tokens for public reads when no App installation is configured (the
   * old app's GITHUB_TOKEN). Rotated by remaining budget, like installations.
   */
  publicTokens?: string[]
  onBudget?: BudgetObserver
  log?: Pick<Console, "warn" | "error">
  fetch?: typeof fetch
}

const DevQuestOctokit = Octokit.plugin(retry, throttling)
export type GitHubClient = InstanceType<typeof DevQuestOctokit>

const REFRESH_WINDOW_MS = 5 * 60 * 1000
const ETAG_TTL_SECONDS = 6 * 60 * 60

/**
 * The only place GitHub tokens are decrypted. Callers say who they act for; the broker
 * picks the token. A 401 marks the account needs_reauth and raises a typed error. It never
 * falls back to another token.
 */
export class TokenBroker {
  private readonly installationBudget = new Map<number, number>()
  private readonly patBudget = new Map<number, number>()

  constructor(private readonly opts: BrokerOptions) {}

  async githubFor(ctx: GitHubContext): Promise<GitHubClient> {
    switch (ctx.kind) {
      case "user":
        return this.forUser(ctx.userId)
      case "installation":
        return this.forInstallation(ctx.installationId)
      case "app-public": {
        const ids = this.opts.app ? this.opts.app.publicInstallations : []
        if (ids.length === 0) {
          // No App installations: fall back to personal access tokens, as the old app did.
          const pats = this.opts.publicTokens ?? []
          if (pats.length === 0) throw new NoTokenError("No GitHub token for public data: set GITHUB_TOKEN, or GitHub App installations")
          const i = [...pats.keys()].sort((a, b) => (this.patBudget.get(b) ?? Infinity) - (this.patBudget.get(a) ?? Infinity))[0]
          return this.build({ auth: pats[i] }, "pat", `pat:${i}`, (remaining) => this.patBudget.set(i, remaining))
        }
        // Rotate by remaining budget: unknown budgets count as full.
        const best = [...ids].sort((a, b) => (this.installationBudget.get(b) ?? Infinity) - (this.installationBudget.get(a) ?? Infinity))[0]
        return this.forInstallation(best)
      }
    }
  }

  /** Encrypt and persist a fresh token set (sign-in or refresh). */
  async storeTokens(userId: string, tokens: GitHubTokenSet): Promise<void> {
    const access = this.opts.cipher.encrypt(tokens.accessToken)
    const refresh = tokens.refreshToken ? this.opts.cipher.encrypt(tokens.refreshToken).value : null
    await this.opts.store.save(userId, {
      accessTokenEnc: access.value,
      refreshTokenEnc: refresh,
      expiresAt: tokens.expiresAt,
      refreshExpiresAt: tokens.refreshExpiresAt,
      keyVersion: access.keyVersion,
    })
  }

  /** Refresh a user's token if it expires within the window. Returns false if the user must sign in again. */
  async refreshIfNeeded(userId: string, force = false): Promise<boolean> {
    const row = await this.opts.store.load(userId)
    if (!row || row.status !== "active") return false
    const expiring = row.expiresAt && row.expiresAt.getTime() - Date.now() < REFRESH_WINDOW_MS
    const staleKey = row.keyVersion !== this.opts.cipher.currentVersion
    if (!force && !expiring && !staleKey) return true
    if (!expiring && staleKey) {
      // Key rotation only: re-encrypt without calling GitHub.
      await this.storeTokens(userId, {
        accessToken: this.opts.cipher.decrypt(row.accessTokenEnc, row.keyVersion),
        refreshToken: row.refreshTokenEnc ? this.opts.cipher.decrypt(row.refreshTokenEnc, row.keyVersion) : null,
        expiresAt: row.expiresAt,
        refreshExpiresAt: row.refreshExpiresAt,
      })
      return true
    }
    if (!row.refreshTokenEnc || (row.refreshExpiresAt && row.refreshExpiresAt.getTime() < Date.now())) {
      // Tokens without a refresh token (legacy OAuth App tokens) don't expire; only fail if they did.
      if (row.expiresAt && row.expiresAt.getTime() < Date.now()) {
        await this.opts.store.markNeedsReauth(userId)
        return false
      }
      return true
    }
    try {
      const refreshed = await refreshUserToken(this.opts.oauth, this.opts.cipher.decrypt(row.refreshTokenEnc, row.keyVersion), this.opts.fetch)
      await this.storeTokens(userId, refreshed)
      return true
    } catch (error) {
      this.opts.log?.warn?.(`Token refresh failed for user ${userId}: ${error instanceof Error ? error.message : "unknown"}`)
      await this.opts.store.markNeedsReauth(userId)
      return false
    }
  }

  private async forUser(userId: string): Promise<GitHubClient> {
    if (!(await this.refreshIfNeeded(userId))) throw new NeedsReauthError(userId)
    const row = await this.opts.store.load(userId)
    if (!row) throw new NeedsReauthError(userId, "No GitHub account linked")
    const token = this.opts.cipher.decrypt(row.accessTokenEnc, row.keyVersion)
    const client = this.build({ auth: token }, "user", `user:${userId}`)
    client.hook.error("request", async (error) => {
      if ((error as { status?: number }).status === 401) {
        await this.opts.store.markNeedsReauth(userId)
        throw new NeedsReauthError(userId)
      }
      throw error
    })
    return client
  }

  private forInstallation(installationId: number): GitHubClient {
    const app = this.opts.app
    if (!app) throw new NoTokenError("GitHub App credentials are not configured")
    const client = this.build(
      { authStrategy: createAppAuth, auth: { appId: app.appId, privateKey: app.privateKey, installationId } },
      "installation",
      `installation:${installationId}`,
      (remaining) => this.installationBudget.set(installationId, remaining),
    )
    return client
  }

  private build(
    authOptions: Record<string, unknown>,
    tokenClass: TokenClass,
    cacheScope: string,
    onRemaining?: (remaining: number) => void,
  ): GitHubClient {
    const log = this.opts.log ?? console
    const client = new DevQuestOctokit({
      ...authOptions,
      userAgent: "DevQuest",
      request: this.opts.fetch ? { fetch: this.opts.fetch } : undefined,
      throttle: {
        onRateLimit: (retryAfter: number, options: { method: string; url: string }, _o: unknown, retryCount: number) => {
          log.warn?.(`GitHub rate limit on ${options.method} ${options.url}; retry after ${retryAfter}s`)
          return retryCount < 1
        },
        onSecondaryRateLimit: (retryAfter: number, options: { method: string; url: string }) => {
          log.warn?.(`GitHub secondary rate limit on ${options.method} ${options.url}; retry after ${retryAfter}s`)
          return false
        },
      },
      retry: { doNotRetry: [400, 401, 403, 404, 410, 422, 451] },
    })

    const cache = this.opts.cache
    client.hook.wrap("request", async (request, options) => {
      const cacheable = cache && options.method === "GET"
      const key = cacheable ? `gh:etag:${cacheScope}:${options.url}:${JSON.stringify(options.query ?? {})}:${String((options as { page?: number }).page ?? "")}` : null
      const cached = key ? await cache!.get<{ etag: string; data: unknown; headers: Record<string, string> }>(key) : null
      if (cached) options.headers = { ...options.headers, "if-none-match": cached.etag }
      try {
        const response = await request(options)
        this.observe(tokenClass, response.headers as Record<string, string | undefined>, onRemaining)
        const etag = (response.headers as Record<string, string | undefined>).etag
        if (key && etag) await cache!.set(key, { etag, data: response.data, headers: {} }, { ttlSeconds: ETAG_TTL_SECONDS })
        return response
      } catch (error) {
        const status = (error as { status?: number }).status
        if (status === 304 && cached) {
          // GitHub doesn't count 304 Not Modified against the rate limit.
          return { status: 200, url: options.url, headers: cached.headers, data: cached.data } as never
        }
        throw error
      }
    })
    return client
  }

  private observe(tokenClass: TokenClass, headers: Record<string, string | undefined>, onRemaining?: (n: number) => void) {
    const remaining = Number(headers["x-ratelimit-remaining"])
    const limit = Number(headers["x-ratelimit-limit"])
    if (Number.isFinite(remaining)) {
      onRemaining?.(remaining)
      this.opts.onBudget?.({ tokenClass, remaining, limit, resource: headers["x-ratelimit-resource"] ?? "core" })
    }
  }
}
