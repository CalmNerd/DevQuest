'use client'

import { useEffect, useState } from 'react'
import type { ScrapedGitHubAchievement } from '@/types/github.types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { AchievementCard } from './GitHubAchievementsBadge'

/**
 * The profile's "GitHub achievements" card. Some users have none, or hide them, so GitHub's
 * achievements tab is empty or missing (e.g. gaearon). Any of those, or a failed fetch,
 * renders nothing instead of an error or an empty card.
 */
export function GitHubAchievementsSection({ login }: { login: string }) {
  const [achievements, setAchievements] = useState<ScrapedGitHubAchievement[]>([])

  useEffect(() => {
    let live = true
    fetch(`/api/github-achievements/${encodeURIComponent(login)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        const list = r?.data?.achievements
        if (live) setAchievements(Array.isArray(list) ? (list as ScrapedGitHubAchievement[]) : [])
      })
      .catch(() => {
        if (live) setAchievements([])
      })
    return () => {
      live = false
    }
  }, [login])

  if (achievements.length === 0) return null

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">GitHub achievements</CardTitle>
        <CardDescription>
          The badges GitHub shows on{' '}
          <a className="underline" href={`https://github.com/${login}?tab=achievements`} target="_blank" rel="noopener noreferrer">
            {login}&apos;s profile
          </a>
          .
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {achievements.map((a, i) => (
            <AchievementCard key={`${a.slug}-${i}`} achievement={a} />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
