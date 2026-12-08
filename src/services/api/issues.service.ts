import { githubFetch } from "@/lib/github-token-pool"

interface GetUserDetailsInput {
  owner: string
  repo: string
  issueNumber: number
}

const githubGet = async (url: string, userToken?: string) => {
  // User token first (if any), then rotate through app tokens on rate limit
  const res = await githubFetch(url, { headers: { Accept: "application/vnd.github+json" } }, { userToken })
  if (!res.ok) throw new Error(`GitHub API error: ${res.status} ${res.statusText}`)
  return res.json()
}

export const getIssues = async (query: string, page: string, perPage: string = "10", userToken?: string) => {
  return githubGet(`https://api.github.com/search/issues?q=${query}&page=${page}&per_page=${perPage}`, userToken)
}

export const getIssueDetails = async (payload: GetUserDetailsInput, userToken?: string) => {
  return githubGet(
    `https://api.github.com/repos/${payload.owner}/${payload.repo}/issues/${payload.issueNumber}`,
    userToken,
  )
}

export const issuesService = {
  getIssues,
  getIssueDetails,
}
