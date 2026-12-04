import type { z } from 'zod'
import type { issueItem, repoItem } from '@devquest/contracts'

export type IssueItem = z.infer<typeof issueItem>
export type RepoItem = z.infer<typeof repoItem>

/** Query-string helper: drops empty values so links stay short. */
export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) q.set(k, String(v))
  const s = q.toString()
  return s ? `?${s}` : ''
}

export function money(cents: number, currency: string) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100)
  } catch {
    return `${(cents / 100).toLocaleString('en')} ${currency}`
  }
}

export function ago(iso: string | null) {
  if (!iso) return ''
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  if (days < 1) return 'today'
  if (days < 30) return `${days}d ago`
  if (days < 365) return `${Math.floor(days / 30)}mo ago`
  return `${Math.floor(days / 365)}y ago`
}

/** Search params as a flat record (first value wins). */
export function flat(sp: Record<string, string | string[] | undefined>) {
  return Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>
}
