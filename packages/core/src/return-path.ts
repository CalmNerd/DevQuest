/**
 * Returns a same-origin path that is safe to redirect to after sign-in or
 * sign-out. Anything that could leave the site (absolute URLs, protocol-relative
 * `//host`, backslash tricks, control characters) falls back to `/`.
 */
export function safeReturnPath(input: string | null | undefined, fallback = '/'): string {
  if (!input || typeof input !== 'string') return fallback
  if (input.length > 2048) return fallback
  // Must be an absolute path on this origin.
  if (!input.startsWith('/')) return fallback
  // `//evil.com` and `/\evil.com` are treated as protocol-relative by browsers.
  if (input.startsWith('//') || input.startsWith('/\\')) return fallback
  // Reject control characters and backslashes anywhere (browsers normalise `\` to `/`).
  if (/[\u0000-\u001f\u007f\\]/.test(input)) return fallback

  // Final check: resolving against a dummy origin must stay on that origin.
  try {
    const base = 'https://devquest.invalid'
    const url = new URL(input, base)
    if (url.origin !== base) return fallback
    return url.pathname + url.search + url.hash
  } catch {
    return fallback
  }
}
