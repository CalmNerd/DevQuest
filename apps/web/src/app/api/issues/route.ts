import { type NextRequest, NextResponse } from 'next/server'
import { serverApi } from '@/lib/api/server'
import { errorResponse } from '@/lib/github/search'

export const dynamic = 'force-dynamic'

/** Issue search for Hunt Issues: the same query building and response as before. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const query = sp.get('q') || ''
  const state = sp.get('state') || 'open'
  const language = sp.get('language') || ''
  const label = sp.get('label') || ''
  const page = Math.min(10, Math.max(1, Number.parseInt(sp.get('page') || '1') || 1))
  const perPage = Math.min(100, Math.max(1, Number.parseInt(sp.get('per_page') || '10') || 10))

  let searchQuery = query
  if (state !== 'all') searchQuery += ` state:${state}`
  if (language && language !== 'all') searchQuery += ` language:${language}`
  if (label) searchQuery += ` label:"${label}"`
  // Without this GitHub also returns pull requests.
  if (!/\bis:(issue|pr|pull-request)\b/.test(searchQuery)) searchQuery += ' is:issue'

  try {
    const issues = await serverApi().call('githubSearchIssues', { query: { q: searchQuery.trim().slice(0, 256), page, per_page: perPage } })
    const totalPages = Math.ceil(Math.min(issues.total_count, 1000) / perPage)
    const hasNextPage = page < totalPages
    const hasPrevPage = page > 1
    return NextResponse.json({
      ...issues,
      pagination: {
        current_page: page,
        per_page: perPage,
        total_count: issues.total_count,
        total_pages: totalPages,
        has_next_page: hasNextPage,
        has_prev_page: hasPrevPage,
        next_page: hasNextPage ? page + 1 : null,
        prev_page: hasPrevPage ? page - 1 : null,
      },
    })
  } catch (error) {
    return errorResponse(error, 'Failed to fetch issues from GitHub')
  }
}
