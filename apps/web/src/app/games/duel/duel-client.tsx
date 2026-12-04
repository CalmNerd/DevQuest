'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type { z } from 'zod'
import type { DuelView, queueStatus } from '@devquest/contracts'
import { ApiError } from '@devquest/api-client'
import { browserApi } from '@/lib/api/browser'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Question, useCountdown } from '@/components/games/Question'

type Queue = z.infer<typeof queueStatus>

/**
 * Ranked duel: join the queue, get matched near your rating, then play five rounds live.
 * The server runs the rounds and deadlines; this page follows its events over SSE and
 * refetches the match on each one.
 */
export function DuelClient() {
  const [queue, setQueue] = useState<Queue | null>(null)
  const [duel, setDuel] = useState<DuelView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const offset = useRef(0)

  const refreshQueue = useCallback(async () => {
    try {
      const q = await browserApi.call('duelQueue')
      setQueue(q)
      return q
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? 'signin' : e instanceof Error ? e.message : 'Something went wrong')
      return null
    }
  }, [])

  const loadDuel = useCallback(async (id: string) => {
    const { duel } = await browserApi.call('duel', { params: { id } })
    offset.current = Date.parse(duel.serverTime) - Date.now()
    setDuel((prev) => {
      if (!prev || prev.round !== duel.round) setPicked(null)
      return duel
    })
  }, [])

  useEffect(() => {
    void refreshQueue()
  }, [refreshQueue])

  // Queued: keep asking; each ask also retries matching with a wider rating window.
  useEffect(() => {
    if (queue?.status !== 'queued') return
    const t = setInterval(refreshQueue, 2000)
    return () => clearInterval(t)
  }, [queue?.status, refreshQueue])

  const matchId = queue?.status === 'matched' ? queue.matchId : null
  useEffect(() => {
    if (!matchId) return
    void loadDuel(matchId)
    const events = new EventSource(`/api/v1/duels/${matchId}/events`)
    const onEvent = () => void loadDuel(matchId)
    for (const name of ['round', 'answered', 'finished']) events.addEventListener(name, onEvent)
    return () => events.close()
  }, [matchId, loadDuel])

  // Timers as a fallback to events: refetch when a round opens and just after it closes.
  useEffect(() => {
    if (!duel || duel.status !== 'active') return
    const now = Date.now() + offset.current
    const startsIn = Date.parse(duel.roundStartsAt) - now
    const closesIn = Date.parse(duel.deadline) - now + 2000
    const wait = startsIn > 0 && !duel.question ? startsIn + 50 : Math.max(500, closesIn)
    const t = setTimeout(() => void loadDuel(duel.id), wait)
    return () => clearTimeout(t)
  }, [duel, loadDuel])

  const startsIn = useCountdown(duel && !duel.question ? duel.roundStartsAt : null, offset.current)
  const left = useCountdown(duel?.question ? duel.deadline : null, offset.current)

  const answer = async (index: number) => {
    if (!duel || picked !== null) return
    setPicked(index)
    try {
      const r = await browserApi.call('duelAnswer', { params: { id: duel.id }, body: { round: duel.round, answer: index } })
      setDuel(r.duel)
      if (r.duel.round !== duel.round) setPicked(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the answer')
    }
  }

  if (error === 'signin') {
    return (
      <p className="text-muted-foreground">
        <a className="underline" href="/api/v1/auth/github/start?return=/games/duel">Sign in</a> to play ranked duels.
      </p>
    )
  }
  if (error) return <p className="text-red-600">{error}</p>
  if (!queue) return <p className="text-muted-foreground">Loading…</p>

  if (!matchId || !duel) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Ranked duel</CardTitle>
          <CardDescription>
            Your rating: {queue.rating.rating}
            {queue.rating.provisional ? ' (provisional)' : ''} · {queue.rating.wins}/{queue.rating.games} won
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {queue.status === 'queued' ? (
            <>
              <p>Looking for an opponent near your rating… {queue.waitingSeconds}s. The range widens the longer you wait.</p>
              <Button variant="outline" onClick={async () => setQueue(await browserApi.call('duelLeave'))}>
                Leave the queue
              </Button>
            </>
          ) : (
            <Button onClick={async () => setQueue(await browserApi.call('duelJoin'))}>Find an opponent</Button>
          )}
        </CardContent>
      </Card>
    )
  }

  const last = duel.history[duel.history.length - 1]
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle>{duel.game.title}</CardTitle>
          <span className="text-sm text-muted-foreground">
            Round {Math.min(duel.round, duel.rounds)}/{duel.rounds}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-4 pt-2 text-sm">
          {[duel.you, duel.opponent].map((p, i) => (
            <div key={i} className={i ? 'text-right' : ''}>
              <div className="font-medium">
                {i ? '' : 'You · '}@{p.login} <span className="text-muted-foreground">({p.rating})</span>
              </div>
              <div className="text-2xl font-bold tabular-nums">{p.score}</div>
              {duel.status === 'active' && <div className="text-xs text-muted-foreground">{p.answered ? 'answered' : 'thinking…'}</div>}
            </div>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {duel.status !== 'active' ? (
          <div className="space-y-3">
            <p className="text-2xl font-bold">{duel.result === 'win' ? 'You won!' : duel.result === 'loss' ? 'You lost.' : duel.result === 'draw' ? 'Draw.' : 'No contest.'}</p>
            {duel.ratingDelta !== null && (
              <p className="text-muted-foreground">
                Rating {duel.ratingDelta >= 0 ? '+' : ''}
                {Math.round(duel.ratingDelta)}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                onClick={async () => {
                  setDuel(null)
                  setQueue(await browserApi.call('duelJoin'))
                }}
              >
                Play again
              </Button>
              <Button variant="outline" asChild>
                <Link href="/leaderboards?metric=game_rating">Leaderboard</Link>
              </Button>
            </div>
          </div>
        ) : duel.question ? (
          <>
            <p className="text-sm tabular-nums text-muted-foreground">{left}s left</p>
            <Question key={duel.round} q={duel.question} onAnswer={answer} disabled={picked !== null || duel.you.answered || left === 0} picked={picked} />
            {(picked !== null || duel.you.answered) && <p className="text-sm text-muted-foreground">Answer locked in. Waiting for your opponent…</p>}
          </>
        ) : (
          <p className="text-lg">
            {last ? `Round ${last.round}: you ${last.yourPoints > 0 ? `scored ${last.yourPoints}` : 'missed'}, they ${last.theirPoints > 0 ? `scored ${last.theirPoints}` : 'missed'}. ` : ''}
            Round {duel.round} starts in {startsIn ?? 0}s…
          </p>
        )}
      </CardContent>
    </Card>
  )
}
