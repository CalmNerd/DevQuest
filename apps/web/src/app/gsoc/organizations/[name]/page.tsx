import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { ApiError } from '@devquest/api-client'
import { Button } from '@/components/ui/button'
import { OrganizationDetailClient } from '@/components/gsoc'
import { IssueList } from '@/components/discovery/IssueList'
import { RepoList } from '@/components/discovery/RepoList'
import { publicApi } from '@/lib/api/server'
import type { GSoCOrganizationDetails } from '@/types'

// Rendered per request (the API may be unreachable at build time); the API fetch itself is cached for an hour.
export const dynamic = 'force-dynamic'

/** Org detail: history and past projects, plus its top repos and open beginner issues. */
export default async function OrganizationDetailPage({ params }: { params: { name: string } }) {
  const key = decodeURIComponent(params.name)
  let data
  try {
    data = await publicApi({ revalidate: 3600, tags: ['gsoc'] }).call('gsocOrg', { params: { key } })
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error
  }
  if (!data) {
    return (
      <div className="py-12 text-center">
        <h2 className="mb-4 text-2xl font-bold">Organization not found</h2>
        <p className="mb-6 text-muted-foreground">The organization you&apos;re looking for doesn&apos;t exist.</p>
        <Link href="/gsoc">
          <Button>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Organizations
          </Button>
        </Link>
      </div>
    )
  }
  const org = data.organization
  return (
    <div className="space-y-10">
      <OrganizationDetailClient organization={org as unknown as GSoCOrganizationDetails} chartData={data.chartData} />
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Top repositories</h2>
        {org.github_org ? (
          <RepoList items={data.topRepos} empty={`No crawled repositories for github.com/${org.github_org} yet.`} />
        ) : (
          <p className="text-sm text-muted-foreground">This organization isn&apos;t linked to a GitHub org yet.</p>
        )}
      </section>
      {org.github_org && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">Open beginner issues</h2>
            <Link className="text-sm underline" href={`/issues?gsoc=${encodeURIComponent(org.slug)}&unassigned=true`}>
              All issues
            </Link>
          </div>
          <IssueList items={data.beginnerIssues} empty="No open beginner issues right now." />
        </section>
      )}
    </div>
  )
}
