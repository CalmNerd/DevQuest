import Link from 'next/link'
import { TrendingUp } from 'lucide-react'
import { ApiError } from '@devquest/api-client'
import { publicApi } from '@/lib/api/server'
import { RepoList } from '@/components/discovery/RepoList'
import GSoCOrganizationsPreview from '@/components/gsoc/GSoCOrganizationsPreview'

export const dynamic = 'force-dynamic'

export default async function RepositoryHomePage() {
  let trending
  try {
    trending = await publicApi({ revalidate: 900, tags: ['repos'] }).call('reposTrending', { query: { window: '7', limit: 6 } })
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
  }
  return (
    <div className="mx-auto max-w-6xl space-y-8 p-6">
      <div className="space-y-2 text-center">
        <div className="mb-4 flex items-center justify-center gap-3">
          <TrendingUp className="h-8 w-8 text-primary" />
          <h1 className="text-3xl font-bold">Explore repositories</h1>
        </div>
        <p className="text-lg text-muted-foreground">What&apos;s gaining stars this week, and where to start contributing.</p>
        <div className="flex justify-center gap-4 text-sm">
          <Link className="underline" href="/repositories/explore">Browse with filters</Link>
          <Link className="underline" href="/repositories/explore?hasGoodFirstIssues=true">Repos with good first issues</Link>
          <Link className="underline" href="/repositories/trending">All trending</Link>
        </div>
      </div>
      {trending && trending.items.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Trending this week</h2>
          <RepoList items={trending.items} gained="this week" />
        </section>
      )}
      <GSoCOrganizationsPreview />
    </div>
  )
}
