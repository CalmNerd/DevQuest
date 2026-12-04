'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { z } from 'zod'
import type { savedFilter } from '@devquest/contracts'
import { ApiError } from '@devquest/api-client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { browserApi } from '@/lib/api/browser'
import { qs } from '@/components/discovery/types'

type Saved = z.infer<typeof savedFilter>

/** The user's saved filters, with a weekly-alert count, and a button to save the current one. */
export function SavedFilters({ current }: { current: Record<string, string> }) {
  const [items, setItems] = useState<Saved[] | null>(null)
  const [name, setName] = useState('')
  const [alert, setAlert] = useState(true)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    browserApi
      .call('savedFilters')
      .then((r) => setItems(r.items))
      .catch((e) => {
        if (!(e instanceof ApiError)) console.error(e)
        setItems(null)
      })
  }, [])

  if (items === null) {
    return (
      <p className="text-sm text-muted-foreground">
        <a className="underline" href="/api/v1/auth/github/start?return=/issues">Sign in</a> to save filters and get a weekly count of new matches.
      </p>
    )
  }

  const save = async () => {
    const { sort, ...rest } = current
    const query = { ...rest, ...(sort ? { sort } : {}) }
    try {
      const { item } = await browserApi.call('createSavedFilter', { body: { name: name || 'My filter', query: query as never, alert: alert ? 'weekly' : 'none' } })
      setItems([item, ...items])
      setName('')
      setMessage('Saved.')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <div className="space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <input className="rounded-md border bg-background px-3 py-1.5 text-sm" placeholder="Name this filter" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={alert} onChange={(e) => setAlert(e.target.checked)} /> Weekly alert
        </label>
        <Button size="sm" onClick={save}>
          Save current filter
        </Button>
        {message && <span className="text-sm text-muted-foreground">{message}</span>}
      </div>
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {items.map((f) => (
            <li key={f.id} className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm">
              <Link
                href={`/issues${qs(f.query as Record<string, string>)}`}
                onClick={() => {
                  if (f.newMatches) browserApi.call('seenSavedFilter', { params: { id: f.id } }).catch(() => {})
                }}
              >
                {f.name}
              </Link>
              {f.newMatches > 0 && <Badge>{f.newMatches} new</Badge>}
              <button
                aria-label={`Delete ${f.name}`}
                className="ml-1 text-muted-foreground hover:text-destructive"
                onClick={async () => {
                  await browserApi.call('deleteSavedFilter', { params: { id: f.id } })
                  setItems(items.filter((x) => x.id !== f.id))
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
