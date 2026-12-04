import 'server-only'
import { NextResponse } from 'next/server'
import { ApiError } from '@devquest/api-client'
import type { GitHubSearchRepo, RepositorySearchFilters } from '@/types/github.types'
import { serverApi } from '@/lib/api/server'

/**
 * Builds GitHub search queries exactly as the original repositories pages did, and runs them
 * through the API (which holds the tokens and caches results). The web app has no tokens.
 */
export function buildRepoQuery(filters: RepositorySearchFilters): string {
  let query = filters.query || ''
  query = query ? `${query} in:name` : 'in:name'
  if (!filters.query && !filters.language && !filters.topic && !filters.user && !filters.org) query += ' stars:>0'
  if (filters.language) query += ` language:${filters.language}`
  if (filters.license) query += ` license:${filters.license}`
  if (filters.topic) query += ` topic:${filters.topic}`
  if (filters.user) query += ` user:${filters.user}`
  if (filters.org) query += ` org:${filters.org}`
  if (filters.archived !== undefined) query += ` archived:${filters.archived}`
  if (filters.fork !== undefined) query += ` fork:${filters.fork}`
  if (filters.created) query += ` created:${filters.created}`
  if (filters.pushed) query += ` pushed:${filters.pushed}`
  if (filters.size) query += ` size:${filters.size}`
  if (filters.stars) query += ` stars:${filters.stars}`
  if (filters.forks) query += ` forks:${filters.forks}`
  return query.trim()
}

export async function searchRepositories(filters: RepositorySearchFilters) {
  return serverApi().call('githubSearchRepos', {
    query: {
      q: buildRepoQuery(filters).slice(0, 256),
      sort: filters.sort || 'stars',
      order: (filters.order as 'asc' | 'desc') || 'desc',
      page: Math.min(10, Math.max(1, filters.page || 1)),
      per_page: Math.min(100, Math.max(1, filters.per_page || 10)),
    },
  }) as unknown as Promise<{ total_count: number; incomplete_results: boolean; items: GitHubSearchRepo[] }>
}

export type TrendPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | '2024' | '2023' | '2022' | '2021' | '2020'

/** created: filter for a trending period, as before. */
export function createdFilter(period: string, now = new Date()): string {
  if (/^\d{4}$/.test(period)) return `${period}-01-01..${period}-12-31`
  const day = (ms: number) => new Date(now.getTime() - ms).toISOString().split('T')[0]
  switch (period) {
    case 'daily':
      return `>${day(86_400_000)}`
    case 'monthly':
      return `>${day(30 * 86_400_000)}`
    case 'yearly':
      return `>${new Date(Date.UTC(now.getUTCFullYear(), 0, 1)).toISOString().split('T')[0]}`
    default:
      return `>${day(7 * 86_400_000)}`
  }
}

export function trendScore(repo: GitHubSearchRepo, index: number): number {
  const positionScore = (30 - index) / 30
  const starsScore = Math.log(repo.stargazers_count + 1) / 10
  const forksScore = Math.log(repo.forks_count + 1) / 10
  const daysSinceUpdate = (Date.now() - new Date(repo.updated_at).getTime()) / 86_400_000
  const recencyScore = Math.max(0, 1 - daysSinceUpdate / 30)
  return positionScore * 0.3 + starsScore * 0.3 + forksScore * 0.2 + recencyScore * 0.2
}

/** The API's error as the old routes answered it: `{ error }` with the same status. */
export function errorResponse(error: unknown, fallback: string) {
  if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error(fallback, error)
  return NextResponse.json({ error: fallback }, { status: 500 })
}
