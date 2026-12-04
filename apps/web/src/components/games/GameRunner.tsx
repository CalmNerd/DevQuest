'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type { GameSessionView } from '@devquest/contracts'
import { ApiError } from '@devquest/api-client'
import { browserApi } from '@/lib/api/browser'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Question, useCountdown } from './Question'

type Feedback = { correct: boolean; late: boolean; points: number; explanation: string | null; choice: string | null }

/**
 * Plays a solo or daily run. Each answer goes to the server, which checks it and hands out
 * the next question; a round left past its deadline counts as missed.
 */
export function GameRunner({ mode, game, difficulty }: { mode: 'solo' | 'daily'; game?: string; difficulty?: number }) {
  const [session, setSession] = useState<GameSessionView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const started = useRef(false)
  const ticking = useCountdown(session?.deadline ?? null)
  // Clamp: the browser clock can run a little behind the server's.
  const left = ticking === null || !session ? ticking : Math.min(ticking, session.limitMs / 1000)

  const start = useCallback(async () => {
    setError(null)
    setFeedback(null)
    try {
      setSession((await browserApi.call('gameStart', { body: { mode, game, difficulty } })).session)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setError('signin')
      else setError(e instanceof Error ? e.message : 'Could not start the game')
    }
  }, [mode, game, difficulty])

  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
  }, [start])

  // Out of time: ask the server, which records the miss and moves on.
  useEffect(() => {
    if (!session || session.finished || left !== 0 || busy) return
    const t = setTimeout(async () => {
      const { session: next } = await browserApi.call('gameSession', { params: { id: session.id } })
      if (next.round !== session.round || next.finished) setFeedback({ correct: false, late: true, points: 0, explanation: null, choice: null })
      setSession(next)
    }, 1600)
    return () => clearTimeout(t)
  }, [session, left, busy])

  const answer = async (index: number) => {
    if (!session || busy) return
    setBusy(true)
    try {
      const r = await browserApi.call('gameAnswer', { params: { id: session.id }, body: { round: session.round, answer: index } })
      setFeedback({ correct: r.correct, late: r.late, points: r.points, explanation: r.explanation, choice: session.question?.choices[r.correctIndex] ?? null })
      setSession(r.session)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the answer')
    } finally {
      setBusy(false)
    }
  }

  if (error === 'signin') {
    return (
      <p className="text-muted-foreground">
        <a className="underline" href={`/api/v1/auth/github/start?return=${encodeURIComponent(typeof window === 'undefined' ? '/games' : window.location.pathname)}`}>Sign in</a> to play and earn points.
      </p>
    )
  }
  if (error) return <p className="text-red-600">{error}</p>
  if (!session) return <p className="text-muted-foreground">Loading…</p>

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle>{session.game.title}</CardTitle>
          <span className="text-sm tabular-nums text-muted-foreground">
            Round {session.round}/{session.rounds} · score {session.score} · streak {session.streak}
          </span>
        </div>
        <CardDescription>{session.mode === 'daily' ? "Today's challenge: same questions for everyone, one try." : session.game.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {feedback && (
          <div role="status" className={feedback.correct ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}>
            {feedback.correct ? `Correct, +${feedback.points}.` : feedback.late ? 'Out of time.' : `Not quite${feedback.choice ? `: it was ${feedback.choice}` : ''}.`}
            {feedback.explanation && <span className="ml-1 text-muted-foreground">{feedback.explanation}</span>}
          </div>
        )}
        {session.finished ? (
          <div className="space-y-3">
            <p className="text-2xl font-bold">
              {session.score} points · {session.correct}/{session.rounds} correct
            </p>
            {session.flags.length > 0 ? (
              <p className="text-sm text-muted-foreground">This run was flagged for unusual timing, so it earns no points.</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {session.pointsAwarded ? `${session.pointsAwarded} DevQuest points added.` : 'Practice run: the first few runs each day earn points.'} Saved to your{' '}
                <Link className="underline" href="/games">
                  game history
                </Link>
                .
              </p>
            )}
            <div className="flex gap-2">
              {session.mode === 'solo' && <Button onClick={start}>Play again</Button>}
              <Button variant="outline" asChild>
                <Link href="/games">All games</Link>
              </Button>
            </div>
          </div>
        ) : (
          session.question && (
            <>
              <div className="h-1.5 overflow-hidden rounded bg-muted" aria-hidden>
                <div className="h-full bg-primary transition-all" style={{ width: `${((left ?? 0) * 1000 * 100) / session.limitMs}%` }} />
              </div>
              <p className="text-sm tabular-nums text-muted-foreground">{left}s left</p>
              <Question key={session.round} q={session.question} onAnswer={answer} disabled={busy || left === 0} />
            </>
          )
        )}
      </CardContent>
    </Card>
  )
}
