import { publicApi } from '@/lib/api/server'
import { GSoCOverviewClient } from './GSoCOverviewClient'

// Rendered per request (the API may be unreachable at build time); the API fetch itself is cached for an hour.
export const dynamic = 'force-dynamic'

export default async function GSoCOverviewPage() {
  const { chartData, stats } = await publicApi({ revalidate: 3600, tags: ['gsoc'] }).call('gsocOverview')
  return <GSoCOverviewClient stats={stats} chartData={chartData} />
}
