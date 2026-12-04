import Link from 'next/link'
import { Card, CardContent } from '@/components/ui/card'
import { Calendar, Code, Users } from 'lucide-react'
import { ApiError } from '@devquest/api-client'
import type { GSoCOrganizationSummary } from '@/types'
import { OrganizationsBrowser } from '@/components/gsoc/OrganizationsBrowser'
import { publicApi } from '@/lib/api/server'

// Rendered per request (the API may be unreachable at build time); the API fetch itself is cached for an hour.
export const dynamic = 'force-dynamic'

/** Org explorer: every GSoC org since 2016 from Postgres, filtered in the browser. */
export default async function GSoCPage() {
  let data
  try {
    data = await publicApi({ revalidate: 3600, tags: ['gsoc'] }).call('gsocOrgs', {})
  } catch (error) {
    if (error instanceof ApiError && error.code === 'feature_disabled') return <p className="py-10 text-center text-muted-foreground">The GSoC explorer is not turned on yet.</p>
    throw error
  }
  const organizations = data.organizations as GSoCOrganizationSummary[]
  const stats = [
    { icon: Calendar, value: data.years.length, label: 'Years' },
    { icon: Users, value: organizations.length, label: 'Organizations' },
    { icon: Code, value: organizations.reduce((s, o) => s + o.num_projects, 0), label: 'Projects' },
    { icon: Users, value: organizations.reduce((s, o) => s + o.years.length, 0), label: 'Total Participations' },
  ]
  return (
    <div className="space-y-8">
      <p className="text-sm">
        Preparing for GSoC? <Link className="font-medium underline" href="/gsoc/prep">Pick your target organizations</Link> and track your pull requests, issues and reviews there.
      </p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        {stats.map(({ icon: Icon, value, label }) => (
          <Card key={label} className="border-primary/20">
            <CardContent className="p-6">
              <div className="flex items-center gap-3">
                <Icon className="h-5 w-5 text-primary" />
                <div>
                  <p className="text-2xl font-bold">{value.toLocaleString('en')}</p>
                  <p className="text-sm text-muted-foreground">{label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <OrganizationsBrowser organizations={organizations} categories={data.facets.categories} years={data.years} technologies={data.facets.technologies} topics={data.facets.topics} />
    </div>
  )
}
