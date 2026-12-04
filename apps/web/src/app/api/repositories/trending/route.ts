import { type NextRequest, NextResponse } from 'next/server'
import type { RepositorySearchFilters } from '@/types/github.types'
import { createdFilter, errorResponse, searchRepositories, trendScore } from '@/lib/github/search'

export const dynamic = 'force-dynamic'

/** Trending repositories (new repos by stars or forks for a period, or all-time top), as before. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const type = sp.get('type') || 'stars'
  const period = sp.get('period') || 'weekly'
  const language = sp.get('language') || undefined
  const limit = Math.min(100, Number.parseInt(sp.get('limit') || '30') || 30)
  const page = Number.parseInt(sp.get('page') || '1') || 1
  const sort = (sp.get('sort') as RepositorySearchFilters['sort']) || 'stars'

  const filters: RepositorySearchFilters =
    type === 'all-time'
      ? { query: '', language, sort, order: 'desc', page, per_page: limit }
      : { query: 'in:name', sort: type === 'forks' ? 'forks' : 'stars', order: 'desc', created: createdFilter(period), language, page, per_page: limit }

  try {
    const response = await searchRepositories(filters)
    let repositories = response.items.map((repo, index) => (type === 'all-time' ? repo : { ...repo, trend_score: trendScore(repo, index), period }))
    if (type !== 'all-time') repositories = [...repositories].sort((a, b) => ((b as { trend_score: number }).trend_score ?? 0) - ((a as { trend_score: number }).trend_score ?? 0))
    const total = Math.min(response.total_count, 1000)
    return NextResponse.json({
      repositories,
      type,
      period,
      language,
      total_count: total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      currentPage: page,
      hasNextPage: page * limit < total && page < 10,
      hasPrevPage: page > 1,
      generated_at: new Date().toISOString(),
    })
  } catch (error) {
    return errorResponse(error, 'Failed to fetch trending repositories from GitHub')
  }
}
