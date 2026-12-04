'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

const VARIANTS = [
  ['stats', 'Stats', 'Power level, contributions, stars, pull requests and top achievements'],
  ['streak', 'Streak', 'Current and longest contribution streaks'],
  ['languages', 'Languages', 'Top languages by code size'],
  ['game', 'Games', 'Duel rating and best daily challenge score'],
  ['gsoc', 'GSoC prep', 'Contributions to your target GSoC organizations'],
] as const

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i

/** Pick a user, theme and format, preview every card and copy the Markdown or HTML. */
export function CardBuilder({ initialLogin }: { initialLogin: string }) {
  const router = useRouter()
  const [input, setInput] = useState(initialLogin)
  const [login, setLogin] = useState(initialLogin)
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const [format, setFormat] = useState<'svg' | 'png'>('svg')
  const [copied, setCopied] = useState<string | null>(null)
  const origin = typeof window === 'undefined' ? '' : window.location.origin

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const next = input.trim().replace(/^@/, '')
    if (!LOGIN.test(next)) return
    setLogin(next)
    router.replace(`/cards?login=${encodeURIComponent(next)}`, { scroll: false })
  }

  const copy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(key)
    setTimeout(() => setCopied(null), 2000)
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input className="max-w-xs" value={input} onChange={(e) => setInput(e.target.value)} placeholder="GitHub username" aria-label="GitHub username" />
        <Button type="submit" disabled={!LOGIN.test(input.trim().replace(/^@/, ''))}>
          Show cards
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          {(['dark', 'light'] as const).map((t) => (
            <Button key={t} type="button" size="sm" variant={t === theme ? 'default' : 'outline'} onClick={() => setTheme(t)}>
              {t === 'dark' ? 'Dark' : 'Light'}
            </Button>
          ))}
          {(['svg', 'png'] as const).map((f) => (
            <Button key={f} type="button" size="sm" variant={f === format ? 'default' : 'outline'} onClick={() => setFormat(f)}>
              {f.toUpperCase()}
            </Button>
          ))}
        </div>
      </form>

      {!login ? (
        <p className="text-muted-foreground">Enter a GitHub username to see their cards. Anyone on GitHub works; sign in to start with your own.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {VARIANTS.map(([variant, label, description]) => {
            const path = `/card/${encodeURIComponent(login)}/${variant}.${format}?theme=${theme}`
            const profile = `${origin}/u/${encodeURIComponent(login)}`
            const markdown = `[![DevQuest ${label}](${origin}${path})](${profile})`
            const html = `<a href="${profile}"><img src="${origin}${path}" alt="DevQuest ${label}" /></a>`
            return (
              <Card key={variant}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">{label}</CardTitle>
                  <CardDescription>{description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={path} alt={`${label} card for ${login}`} className="w-full max-w-[495px]" loading="lazy" />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => copy(`${variant}:md`, markdown)}>
                      {copied === `${variant}:md` ? 'Copied' : 'Copy Markdown'}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => copy(`${variant}:html`, html)}>
                      {copied === `${variant}:html` ? 'Copied' : 'Copy HTML'}
                    </Button>
                    <Button size="sm" variant="ghost" asChild>
                      <a href={path} target="_blank" rel="noopener noreferrer">
                        Open image
                      </a>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
