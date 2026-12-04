'use client'

import { useEffect, useState } from 'react'
import type { z } from 'zod'
import type { gameQuestion } from '@devquest/contracts'
import { cn } from '@/lib/utils'

export type QuestionData = z.infer<typeof gameQuestion>

/** Seconds left until an ISO deadline, ticking. `offsetMs` corrects for the server clock. */
export function useCountdown(deadline: string | null, offsetMs = 0) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  if (!deadline) return null
  return Math.max(0, Math.ceil((Date.parse(deadline) - (now + offsetMs)) / 1000))
}

/** A multiple-choice question. The answer is never on the client; `reveal` marks it after the server says. */
export function Question({
  q,
  onAnswer,
  disabled,
  picked,
  reveal,
}: {
  q: QuestionData
  onAnswer: (index: number) => void
  disabled?: boolean
  picked?: number | null
  reveal?: number | null
}) {
  return (
    <div className="space-y-4">
      <p className="text-lg font-medium">{q.prompt}</p>
      {q.code && (
        <pre className="overflow-x-auto rounded-md bg-muted p-4 text-sm" aria-label={`${q.language ?? 'code'} snippet`}>
          <code>{q.code}</code>
        </pre>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {q.choices.map((choice, i) => (
          <button
            key={i}
            type="button"
            disabled={disabled}
            onClick={() => onAnswer(i)}
            className={cn(
              'rounded-md border px-4 py-3 text-left font-mono text-sm transition-colors',
              !disabled && 'hover:border-primary hover:bg-primary/5',
              picked === i && 'border-primary',
              reveal === i && 'border-green-600 bg-green-600/10',
              reveal !== null && reveal !== undefined && picked === i && reveal !== i && 'border-red-600 bg-red-600/10',
            )}
          >
            <span className="mr-2 text-muted-foreground">{String.fromCharCode(65 + i)}</span>
            {choice}
          </button>
        ))}
      </div>
    </div>
  )
}
