import { MessageSquare, GitPullRequest, Star } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { ago, money, type IssueItem } from './types'

export function IssueList({ items, empty = 'No issues match these filters.' }: { items: IssueItem[]; empty?: string }) {
  if (!items.length) return <p className="py-10 text-center text-muted-foreground">{empty}</p>
  return (
    <ul className="divide-y rounded-md border">
      {items.map((i) => (
        <li key={i.key} className="space-y-2 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <a className="font-medium hover:underline" href={i.url} target="_blank" rel="noopener noreferrer">
                {i.title}
              </a>
              <div className="text-sm text-muted-foreground">
                {i.repoFullName}#{i.number}
                {i.createdAt && <> · opened {ago(i.createdAt)}</>}
                {i.repo?.gsocOrg && <> · GSoC: {i.repo.gsocOrg}</>}
              </div>
            </div>
            {i.bounty ? (
              <Badge className="bg-green-600 text-white hover:bg-green-600" title={`Parser confidence ${Math.round(i.bounty.confidence * 100)}%`}>
                {money(i.bounty.amountCents, i.bounty.currency)}
              </Badge>
            ) : i.isBounty ? (
              <Badge variant="outline">Bounty</Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {i.difficulty && <Badge variant="secondary">{i.difficulty}</Badge>}
            {i.labels.slice(0, 5).map((l) => (
              <Badge key={l} variant="outline" className="font-normal">
                {l}
              </Badge>
            ))}
            <span className="flex items-center gap-1">
              <MessageSquare className="h-3 w-3" aria-hidden /> {i.comments}
            </span>
            {i.linkedPr && (
              <span className="flex items-center gap-1">
                <GitPullRequest className="h-3 w-3" aria-hidden /> PR linked
              </span>
            )}
            {i.assignees > 0 && <span>assigned</span>}
            {i.repo && (
              <span className="flex items-center gap-1">
                <Star className="h-3 w-3" aria-hidden /> {i.repo.stars.toLocaleString('en')}
                {i.repo.language && <> · {i.repo.language}</>}
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
