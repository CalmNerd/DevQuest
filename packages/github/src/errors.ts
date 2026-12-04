export class NeedsReauthError extends Error {
  readonly code = "needs_reauth"
  constructor(readonly userId: string, reason = "GitHub authorization is no longer valid") {
    super(reason)
  }
}

export class NoTokenError extends Error {
  readonly code = "no_token"
}
