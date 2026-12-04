'use client'

import { useState } from 'react'
import { ApiError } from '@devquest/api-client'
import { Button } from '@/components/ui/button'
import { browserApi } from '@/lib/api/browser'
import { IssueList } from '@/components/discovery/IssueList'
import type { IssueItem } from '@/components/discovery/types'

/** Long-tail search on GitHub with the signed-in user's own token, cached by the API. */
export function LiveSearch({ q }: { q: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'signin' | 'error'>('idle')
  const [items, setItems] = useState<IssueItem[]>([])
  return (
    <div className="space-y-3 border-t pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted-foreground">Not finding it? Search all of GitHub for “{q}”.</p>
        <Button
          size="sm"
          variant="outline"
          disabled={state === 'busy'}
          onClick={async () => {
            setState('busy')
            try {
              const r = await browserApi.call('issuesLive', { query: { q } })
              setItems(r.items)
              setState('done')
            } catch (e) {
              setState(e instanceof ApiError && e.status === 401 ? 'signin' : 'error')
            }
          }}
        >
          Search GitHub
        </Button>
      </div>
      {state === 'signin' && (
        <p className="text-sm">
          GitHub search runs on your own account. <a className="underline" href={`/api/v1/auth/github/start?return=${encodeURIComponent(`/issues?q=${q}`)}`}>Sign in</a> first.
        </p>
      )}
      {state === 'error' && <p className="text-sm text-destructive">GitHub search failed. Try again in a minute.</p>}
      {state === 'done' && <IssueList items={items} empty="GitHub found nothing either." />}
    </div>
  )
}
