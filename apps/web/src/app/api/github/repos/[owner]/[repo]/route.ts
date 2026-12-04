import { NextResponse } from 'next/server'
import { serverApi } from '@/lib/api/server'
import { errorResponse } from '@/lib/github/search'

export const dynamic = 'force-dynamic'

/** A repository with its languages, for the issue list's repo details (same response as before). */
export async function GET(_request: Request, { params }: { params: { owner: string; repo: string } }) {
  try {
    return NextResponse.json(await serverApi().call('githubRepo', { params: { owner: params.owner, repo: params.repo } }))
  } catch (error) {
    return errorResponse(error, 'Failed to fetch repository from GitHub')
  }
}
