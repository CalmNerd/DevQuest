import Link from 'next/link'
import { GitFork, Star, CircleDot } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { ago, type RepoItem } from './types'

export function RepoList({ items, gained, empty = 'No repositories match these filters.' }: { items: (RepoItem & { starsGained?: number })[]; gained?: string; empty?: string }) {
  if (!items.length) return <p className="py-10 text-center text-muted-foreground">{empty}</p>
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {items.map((r) => (
        <li key={r.id} className="space-y-2 rounded-md border p-4">
          <div className="flex items-start justify-between gap-2">
            <a className="min-w-0 truncate font-medium hover:underline" href={`https://github.com/${r.fullName}`} target="_blank" rel="noopener noreferrer">
              {r.fullName}
            </a>
            {r.starsGained !== undefined && (
              <Badge className="shrink-0">
                +{r.starsGained.toLocaleString('en')} {gained}
              </Badge>
            )}
          </div>
          {r.description && <p className="line-clamp-2 text-sm text-muted-foreground">{r.description}</p>}
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {r.language && <span>{r.language}</span>}
            <span className="flex items-center gap-1">
              <Star className="h-3 w-3" aria-hidden /> {r.stars.toLocaleString('en')}
            </span>
            <span className="flex items-center gap-1">
              <GitFork className="h-3 w-3" aria-hidden /> {r.forks.toLocaleString('en')}
            </span>
            {r.goodFirstIssues > 0 && (
              <Link className="flex items-center gap-1 text-green-700 hover:underline dark:text-green-400" href={`/issues?org=${encodeURIComponent(r.fullName.split('/')[0])}&difficulty=beginner&unassigned=true`}>
                <CircleDot className="h-3 w-3" aria-hidden /> {r.goodFirstIssues} good first {r.goodFirstIssues === 1 ? 'issue' : 'issues'}
              </Link>
            )}
            {r.license && <span>{r.license}</span>}
            {r.pushedAt && <span>pushed {ago(r.pushedAt)}</span>}
            {r.gsocOrg && (
              <Link href={`/gsoc/organizations/${encodeURIComponent(r.gsocOrg.slug)}`}>
                <Badge variant="secondary">GSoC</Badge>
              </Link>
            )}
          </div>
          {r.topics.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {r.topics.slice(0, 6).map((t) => (
                <Link key={t} href={`/repositories/explore?topic=${encodeURIComponent(t)}`}>
                  <Badge variant="outline" className="font-normal">
                    {t}
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
