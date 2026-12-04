'use client'

import { useEffect, useState } from 'react'
import type { z } from 'zod'
import type { gameHistory } from '@devquest/contracts'
import { browserApi } from '@/lib/api/browser'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

type History = z.infer<typeof gameHistory>

/**
 * A player's saved runs and totals. With no `login` it shows the signed-in player's own
 * history (and nothing when signed out).
 */
export function GameHistory({ login, title = 'Your games' }: { login?: string; title?: string }) {
  const [data, setData] = useState<History | null>(null)
  const [who, setWho] = useState<string | null>(login ?? null)

  useEffect(() => {
    let live = true
    ;(async () => {
      const name = login ?? (await browserApi.call('me').then((r) => r.user.login).catch(() => null))
      if (!name || !live) return
      setWho(name)
      const h = await browserApi.call('userGames', { params: { login: name } }).catch(() => null)
      if (live) setData(h)
    })()
    return () => {
      live = false
    }
  }, [login])

  if (!who || !data) return null
  const { stats, rating, recent } = data
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{stats.runs === 0 ? 'No finished games yet.' : `Every finished run is saved. ${stats.pointsEarned} points earned from games so far.`}</CardDescription>
      </CardHeader>
      {stats.runs > 0 || rating ? (
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            {[
              ['Runs', stats.runs],
              ['Best score', stats.bestScore],
              ['Correct', `${stats.correctPercent}%`],
              rating ? ['Duel rating', `${rating.rating}${rating.provisional ? '?' : ''} · ${rating.wins}/${rating.games} won`] : ['Best daily', stats.bestDaily ?? '–'],
            ].map(([label, value]) => (
              <div key={label as string} className="rounded-md bg-muted/50 p-2">
                <div className="text-lg font-semibold tabular-nums">{value}</div>
                <div className="text-xs text-muted-foreground">{label}</div>
              </div>
            ))}
          </div>
          {recent.length > 0 && (
            <ul className="divide-y rounded-md border text-sm">
              {recent.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>
                    {r.game.title}
                    <span className="ml-2 text-xs text-muted-foreground">{r.mode === 'daily' ? 'Daily' : 'Solo'} · {new Date(r.finishedAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </span>
                  <span className="tabular-nums">
                    {r.score} pts · {r.correct}/{r.rounds}
                    <span className="ml-2 text-xs text-muted-foreground">{r.flagged ? 'flagged' : r.pointsAwarded ? `+${r.pointsAwarded} DevQuest points` : 'practice'}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      ) : null}
    </Card>
  )
}
