import { type NextRequest, NextResponse } from 'next/server'
import type { RepositorySearchFilters } from '@/types/github.types'
import { errorResponse, searchRepositories } from '@/lib/github/search'

export const dynamic = 'force-dynamic'

/** Repository search for the Discover and Advanced pages (same parameters and response as before). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const bool = (k: string) => (sp.get(k) ? sp.get(k) === 'true' : undefined)
  const filters: RepositorySearchFilters = {
    query: sp.get('query') || sp.get('q') || '',
    sort: (sp.get('sort') as RepositorySearchFilters['sort']) || 'stars',
    order: (sp.get('order') as RepositorySearchFilters['order']) || 'desc',
    language: sp.get('language') || undefined,
    license: sp.get('license') || undefined,
    topic: sp.get('topic') || undefined,
    user: sp.get('user') || undefined,
    org: sp.get('org') || undefined,
    archived: bool('archived'),
    fork: bool('fork'),
    created: sp.get('created') || undefined,
    pushed: sp.get('pushed') || undefined,
    size: sp.get('size') || undefined,
    stars: sp.get('stars') || undefined,
    forks: sp.get('forks') || undefined,
    page: Number.parseInt(sp.get('page') || '1') || 1,
    per_page: Number.parseInt(sp.get('per_page') || '10') || 10,
  }
  try {
    const response = await searchRepositories(filters)
    const page = filters.page!
    // GitHub returns at most 1,000 results for a search.
    const totalPages = Math.ceil(Math.min(response.total_count, 1000) / filters.per_page!)
    const hasNextPage = page < totalPages
    const hasPrevPage = page > 1
    return NextResponse.json({
      ...response,
      pagination: {
        current_page: page,
        per_page: filters.per_page,
        total_count: response.total_count,
        total_pages: totalPages,
        has_next_page: hasNextPage,
        has_prev_page: hasPrevPage,
        next_page: hasNextPage ? page + 1 : null,
        prev_page: hasPrevPage ? page - 1 : null,
      },
    })
  } catch (error) {
    return errorResponse(error, 'Failed to fetch repositories from GitHub')
  }
}
