/**
 * GitHub App user-to-server OAuth. The authorize/exchange endpoints are the same as an
 * OAuth App's, but tokens expire after 8 hours and come with a refresh token.
 */
export interface GitHubTokenSet {
  accessToken: string
  refreshToken: string | null
  expiresAt: Date | null
  refreshExpiresAt: Date | null
}

export interface OAuthAppCredentials {
  clientId: string
  clientSecret: string
}

export function authorizeUrl(creds: OAuthAppCredentials, opts: { redirectUri: string; state: string }): string {
  const url = new URL("https://github.com/login/oauth/authorize")
  url.searchParams.set("client_id", creds.clientId)
  url.searchParams.set("redirect_uri", opts.redirectUri)
  url.searchParams.set("state", opts.state)
  url.searchParams.set("allow_signup", "true")
  return url.toString()
}

async function tokenRequest(params: Record<string, string>, fetchImpl: typeof fetch): Promise<GitHubTokenSet> {
  const res = await fetchImpl("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  })
  if (!res.ok) throw new Error(`GitHub token endpoint returned ${res.status}`)
  const body = (await res.json()) as Record<string, string | number | undefined>
  if (body.error || !body.access_token) throw new Error(`GitHub token error: ${body.error ?? "no access_token"}`)
  const now = Date.now()
  return {
    accessToken: String(body.access_token),
    refreshToken: body.refresh_token ? String(body.refresh_token) : null,
    expiresAt: body.expires_in ? new Date(now + Number(body.expires_in) * 1000) : null,
    refreshExpiresAt: body.refresh_token_expires_in ? new Date(now + Number(body.refresh_token_expires_in) * 1000) : null,
  }
}

export function exchangeCode(creds: OAuthAppCredentials, code: string, redirectUri: string, fetchImpl: typeof fetch = fetch) {
  return tokenRequest({ client_id: creds.clientId, client_secret: creds.clientSecret, code, redirect_uri: redirectUri }, fetchImpl)
}

export function refreshUserToken(creds: OAuthAppCredentials, refreshToken: string, fetchImpl: typeof fetch = fetch) {
  return tokenRequest({ client_id: creds.clientId, client_secret: creds.clientSecret, grant_type: "refresh_token", refresh_token: refreshToken }, fetchImpl)
}
