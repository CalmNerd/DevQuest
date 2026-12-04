import { ApiError } from '@devquest/api-client'
import { publicApi } from '@/lib/api/server'
import { PrepClient } from './prep-client'

export const dynamic = 'force-dynamic'

/** GSoC prep tracker: target orgs and the user's activity there. */
export default async function GsocPrepPage() {
  let orgs
  try {
    orgs = (await publicApi({ revalidate: 3600, tags: ['gsoc'] }).call('gsocOrgs', {})).organizations
  } catch (error) {
    if (error instanceof ApiError && error.code === 'feature_disabled') return <p className="py-10 text-center text-muted-foreground">GSoC prep is not turned on yet.</p>
    throw error
  }
  return (
    <main className="container mx-auto max-w-4xl space-y-4 px-4 py-8">
      <div>
        <h2 className="text-2xl font-bold">Prep tracker</h2>
        <p className="text-muted-foreground">Track your contributions to the organizations you want to apply to.</p>
      </div>
      <PrepClient orgs={orgs.map((o) => ({ slug: o.slug, name: o.name, github_org: o.github_org }))} />
    </main>
  )
}
