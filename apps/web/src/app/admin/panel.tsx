'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { z } from 'zod'
import type { routes } from '@devquest/contracts'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { browserApi } from '@/lib/api/browser'

type Jobs = z.infer<(typeof routes)['adminJobs']['response']>
type Flags = z.infer<(typeof routes)['adminFlags']['response']>['flags']

const statusVariant = { running: 'secondary', succeeded: 'outline', failed: 'destructive' } as const

export function AdminPanel({ jobs, runs, flags }: Jobs & { flags: Flags }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const runJob = async (name: string) => {
    setBusy(name)
    try {
      const { jobId } = await browserApi.call('adminRunJob', { params: { name } })
      setMessage(jobId ? `Queued ${name}.` : `${name} is already queued.`)
      setTimeout(() => router.refresh(), 3000)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not queue the job')
    } finally {
      setBusy(null)
    }
  }

  const toggle = async (key: string, enabled: boolean) => {
    setBusy(key)
    try {
      await browserApi.call('adminSetFlag', { body: { key, enabled } })
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="container mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-semibold">Admin</h1>
      {message && <p className="text-sm text-muted-foreground">{message}</p>}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Run a job</CardTitle>
          <CardDescription>Jobs run on the worker. Scheduled jobs also run on their own.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {jobs.map((name) => (
            <Button key={name} size="sm" variant="outline" disabled={busy === name} onClick={() => runJob(name)}>
              {name}
            </Button>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Feature flags</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {flags.length === 0 && <p className="text-sm text-muted-foreground">No flags yet.</p>}
          {flags.map((f) => (
            <div key={f.key} className="flex items-center justify-between gap-4 rounded-md border p-3">
              <div className="min-w-0">
                <div className="font-mono text-sm">{f.key}</div>
                {f.description && <div className="text-xs text-muted-foreground">{f.description}</div>}
              </div>
              <Button size="sm" variant={f.enabled ? 'default' : 'outline'} disabled={busy === f.key} onClick={() => toggle(f.key, !f.enabled)}>
                {f.enabled ? 'On' : 'Off'}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent job runs</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">Job</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Started (UTC)</th>
                <th className="py-2 pr-4">Took</th>
                <th className="py-2">Error</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="py-2 pr-4 font-mono">{r.job}</td>
                  <td className="py-2 pr-4">
                    <Badge variant={statusVariant[r.status]}>{r.status}</Badge>
                  </td>
                  <td className="py-2 pr-4 tabular-nums">{r.startedAt.replace('T', ' ').slice(0, 19)}</td>
                  <td className="py-2 pr-4 tabular-nums">{r.durationMs === null ? '–' : `${(r.durationMs / 1000).toFixed(1)}s`}</td>
                  <td className="max-w-xs truncate py-2 text-destructive">{r.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </main>
  )
}
