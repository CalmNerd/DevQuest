import type { GitHubClient } from "./broker"

export interface ViewerProfile {
  id: number
  login: string
  name: string | null
  avatarUrl: string
  bio: string | null
  location: string | null
  company: string | null
  websiteUrl: string | null
  twitterUsername: string | null
  createdAt: string
  followers: number
  publicRepos: number
  totalStars: number
  totalForks: number
  topLanguages: { name: string; bytes: number }[]
  contributionYears: number[]
}

export interface YearContributions {
  pullRequests: number
  reviews: number
  issues: number
  restricted: number
  days: { date: string; count: number }[]
}

const PROFILE_QUERY = /* GraphQL */ `
  query Profile($cursor: String) {
    viewer {
      databaseId login name avatarUrl bio location company websiteUrl twitterUsername createdAt
      followers { totalCount }
      repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes { stargazerCount forkCount languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } } }
      }
      contributionsCollection { contributionYears }
    }
  }
`

const YEAR_QUERY = /* GraphQL */ `
  query Year($from: DateTime!, $to: DateTime!) {
    viewer {
      contributionsCollection(from: $from, to: $to) {
        totalPullRequestContributions
        totalPullRequestReviewContributions
        totalIssueContributions
        restrictedContributionsCount
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }
    }
  }
`

interface ProfilePage {
  viewer: {
    databaseId: number
    login: string
    name: string | null
    avatarUrl: string
    bio: string | null
    location: string | null
    company: string | null
    websiteUrl: string | null
    twitterUsername: string | null
    createdAt: string
    followers: { totalCount: number }
    repositories: {
      totalCount: number
      pageInfo: { hasNextPage: boolean; endCursor: string | null }
      nodes: { stargazerCount: number; forkCount: number; languages: { edges: { size: number; node: { name: string } }[] } }[]
    }
    contributionsCollection: { contributionYears: number[] }
  }
}

/** Profile, repos (paged) and contribution years for the token's own user. */
export async function fetchViewerProfile(gh: GitHubClient, maxPages = 10): Promise<ViewerProfile> {
  let cursor: string | null = null
  let first: ProfilePage["viewer"] | null = null
  let stars = 0
  let forks = 0
  const langs = new Map<string, number>()
  for (let page = 0; page < maxPages; page++) {
    const data: ProfilePage = await gh.graphql<ProfilePage>(PROFILE_QUERY, { cursor })
    first ??= data.viewer
    for (const repo of data.viewer.repositories.nodes) {
      stars += repo.stargazerCount
      forks += repo.forkCount
      for (const edge of repo.languages.edges) langs.set(edge.node.name, (langs.get(edge.node.name) ?? 0) + edge.size)
    }
    if (!data.viewer.repositories.pageInfo.hasNextPage) break
    cursor = data.viewer.repositories.pageInfo.endCursor
  }
  const v = first!
  return {
    id: v.databaseId,
    login: v.login,
    name: v.name,
    avatarUrl: v.avatarUrl,
    bio: v.bio,
    location: v.location,
    company: v.company,
    websiteUrl: v.websiteUrl,
    twitterUsername: v.twitterUsername,
    createdAt: v.createdAt,
    followers: v.followers.totalCount,
    publicRepos: v.repositories.totalCount,
    totalStars: stars,
    totalForks: forks,
    topLanguages: [...langs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, bytes]) => ({ name, bytes })),
    contributionYears: v.contributionsCollection.contributionYears,
  }
}

interface YearPage {
  viewer: {
    contributionsCollection: {
      totalPullRequestContributions: number
      totalPullRequestReviewContributions: number
      totalIssueContributions: number
      restrictedContributionsCount: number
      contributionCalendar: { weeks: { contributionDays: { date: string; contributionCount: number }[] }[] }
    }
  }
}

export async function fetchYearContributions(gh: GitHubClient, year: number): Promise<YearContributions> {
  const data = await gh.graphql<YearPage>(YEAR_QUERY, { from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` })
  const c = data.viewer.contributionsCollection
  return {
    pullRequests: c.totalPullRequestContributions,
    reviews: c.totalPullRequestReviewContributions,
    issues: c.totalIssueContributions,
    restricted: c.restrictedContributionsCount,
    days: c.contributionCalendar.weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount }))),
  }
}

export async function fetchAuthenticatedUser(accessToken: string, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json", "User-Agent": "DevQuest" },
  })
  if (!res.ok) throw new Error(`GitHub /user returned ${res.status}`)
  return (await res.json()) as { id: number; login: string; name: string | null; avatar_url: string; location: string | null }
}
