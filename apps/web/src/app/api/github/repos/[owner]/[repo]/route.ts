import { type NextRequest, NextResponse } from 'next/server'

/**
 * Repository details for the issues page. Phase 3 replaces this with the crawled repos in
 * Postgres; until then it is a thin, cached pass-through to the GitHub REST API.
 */
const NAME = /^[A-Za-z0-9_.-]{1,100}$/

export async function GET(_request: NextRequest, { params }: { params: { owner: string; repo: string } }) {
  const { owner, repo } = params
  if (!NAME.test(owner) || !NAME.test(repo)) return NextResponse.json({ error: 'Invalid repository name' }, { status: 400 })
  if (!process.env.GITHUB_TOKEN) return NextResponse.json({ error: 'GitHub token not configured' }, { status: 503 })

  const headers = { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'DevQuest' }
  const base = `https://api.github.com/repos/${owner}/${repo}`
  const [repoRes, langRes] = await Promise.all([fetch(base, { headers, next: { revalidate: 3600 } }), fetch(`${base}/languages`, { headers, next: { revalidate: 3600 } })])
  if (!repoRes.ok) {
    const status = repoRes.status === 404 ? 404 : repoRes.status === 403 || repoRes.status === 429 ? 429 : 502
    return NextResponse.json({ error: status === 404 ? 'Repository not found' : 'GitHub request failed' }, { status })
  }
  const languages = langRes.ok ? await langRes.json() : {}
  return NextResponse.json({ ...(await repoRes.json()), languages }, { headers: { 'Cache-Control': 'public, s-maxage=3600' } })
}
