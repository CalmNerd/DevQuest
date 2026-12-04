'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'

const VARIANTS = [
  ['stats', 'Stats'],
  ['streak', 'Streak'],
  ['languages', 'Languages'],
  ['game', 'Games'],
  ['gsoc', 'GSoC prep'],
] as const

/** Preview of the README cards with a copy button for the Markdown snippet. */
export function ShareCards({ login }: { login: string }) {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [copied, setCopied] = useState<string | null>(null)
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(['dark', 'light'] as const).map((t) => (
          <Button key={t} size="sm" variant={t === theme ? 'default' : 'outline'} onClick={() => setTheme(t)}>
            {t === 'dark' ? 'Dark' : 'Light'}
          </Button>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {VARIANTS.map(([variant, label]) => {
          const path = `/card/${encodeURIComponent(login)}/${variant}.svg?theme=${theme}`
          const markdown = `[![DevQuest ${label}](${origin}${path})](${origin}/u/${encodeURIComponent(login)})`
          return (
            <div key={variant} className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={path} alt={`${label} card`} className="w-full max-w-[495px]" loading="lazy" />
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(markdown)
                  setCopied(variant)
                  setTimeout(() => setCopied(null), 2000)
                }}
              >
                {copied === variant ? 'Copied' : `Copy ${label.toLowerCase()} Markdown`}
              </Button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
