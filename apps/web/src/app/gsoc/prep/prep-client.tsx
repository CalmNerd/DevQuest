'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { z } from 'zod'
import type { gsocTarget } from '@devquest/contracts'
import { ApiError } from '@devquest/api-client'
import { browserApi } from '@/lib/api/browser'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

type Target = z.infer<typeof gsocTarget>
type Org = { slug: string; name: string; github_org: string | null }

/**
 * GSoC prep tracker: pick up to five target orgs; DevQuest counts your PRs, issues and
 * reviews there every day with your own GitHub token.
 */
export function PrepClient({ orgs }: { orgs: Org[] }) {
  const [targets, setTargets] = useState<Target[] | null>(null)
  const [max, setMax] = useState(5)
  const [state, setState] = useState<'loading' | 'signin' | 'ready'>('loading')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  const load = async () => {
    try {
      const r = await browserApi.call('meGsocTargets')
      setTargets(r.targets)
      setMax(r.maxTargets)
      setState('ready')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setState('signin')
      else setMessage(e instanceof Error ? e.message : 'Could not load your targets')
    }
  }
  useEffect(() => {
    void load()
  }, [])

  const save = async (slugs: string[]) => {
    try {
      const r = await browserApi.call('meSetGsocTargets', { body: { orgs: slugs } })
      setTargets(r.targets)
      setMessage('Saved. Counting your activity now; refresh in a minute.')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not save')
    }
  }

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q.length < 2) return []
    return orgs.filter((o) => o.name.toLowerCase().includes(q) || o.slug.includes(q)).slice(0, 8)
  }, [orgs, query])

  if (state === 'signin') {
    return (
      <p className="text-muted-foreground">
        <a className="underline" href="/api/v1/auth/github/start?return=/gsoc/prep">Sign in</a> to track your GSoC preparation.
      </p>
    )
  }
  if (!targets) return <p className="text-muted-foreground">{message ?? 'Loading…'}</p>

  const slugs = targets.map((t) => t.org.slug)
  const totals = targets.reduce((n, t) => ({ prs: n.prs + t.prs, merged: n.merged + t.mergedPrs, issues: n.issues + t.issues, reviews: n.reviews + t.reviews }), { prs: 0, merged: 0, issues: 0, reviews: 0 })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Your target organizations</CardTitle>
          <CardDescription>
            Pick up to {max}. Picking any puts you on the <Link className="underline" href="/leaderboards?scope=gsoc&period=all">GSoC aspirants leaderboard</Link>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {targets.length > 0 && (
            <div className="grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
              {[
                ['Pull requests', totals.prs],
                ['Merged', totals.merged],
                ['Issues', totals.issues],
                ['Reviews', totals.reviews],
              ].map(([label, value]) => (
                <div key={label as string}>
                  <div className="text-2xl font-bold tabular-nums">{value}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
          )}
          <ul className="divide-y rounded-md border">
            {targets.length === 0 && <li className="p-3 text-sm text-muted-foreground">No targets yet. Search below to add one.</li>}
            {targets.map((t) => (
              <li key={t.org.slug} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div>
                  <Link className="font-medium hover:underline" href={`/gsoc/organizations/${t.org.slug}`}>
                    {t.org.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {t.org.githubOrg ? `github.com/${t.org.githubOrg}` : 'No GitHub org mapped yet, so activity can’t be counted'}
                    {t.trackedAt ? ` · checked ${new Date(t.trackedAt).toLocaleDateString('en')}` : ' · not checked yet'}
                  </div>
                </div>
                <div className="flex items-center gap-3 text-sm tabular-nums">
                  <span title="Pull requests (merged)">
                    {t.prs} PRs ({t.mergedPrs} merged)
                  </span>
                  <span>{t.issues} issues</span>
                  <span>{t.reviews} reviews</span>
                  <Button size="sm" variant="ghost" onClick={() => save(slugs.filter((s) => s !== t.org.slug))}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {targets.length < max && (
            <div className="space-y-2">
              <input
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                placeholder="Search GSoC organizations"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search GSoC organizations"
              />
              {matches.length > 0 && (
                <ul className="rounded-md border">
                  {matches.map((o) => (
                    <li key={o.slug} className="flex items-center justify-between p-2 text-sm">
                      <span>
                        {o.name} {o.github_org && <span className="text-muted-foreground">· {o.github_org}</span>}
                      </span>
                      <Button
                        size="sm"
                        disabled={slugs.includes(o.slug)}
                        onClick={() => {
                          setQuery('')
                          void save([...slugs, o.slug])
                        }}
                      >
                        {slugs.includes(o.slug) ? 'Added' : 'Add'}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {message && <p className="text-sm text-muted-foreground">{message}</p>}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        Your first pull request to a target organization unlocks the “First PR to a GSoC org” achievement. Merged PRs there earn 10 points each. Add a{' '}
        <code>gsoc</code> card to your README from <Link className="underline" href="/cards">Share cards</Link>.
      </p>
    </div>
  )
}
