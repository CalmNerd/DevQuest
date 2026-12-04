export async function waitFor(check: () => boolean, timeoutMs = 15000, intervalMs = 25): Promise<void> {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error(`waitFor timed out after ${timeoutMs}ms`)
    await new Promise((r) => setTimeout(r, intervalMs))
  }
}
