import { sql } from "drizzle-orm"
import { loadBackendEnvOrExit } from "@devquest/config"
import { MemoryJobQueue } from "@devquest/jobs-memory"
import { MemoryFlags } from "@devquest/flags-memory"
import { buildContainer, createApp } from "../composition-root"

/**
 * Phase 3 exit check: issue and repo pages answer from Postgres within 300 ms at p95.
 * Seeds synthetic rows (owner "bench-*"), runs each page query through the real HTTP app,
 * prints p50/p95, and removes the rows. Usage:
 *   pnpm --filter @devquest/api bench:discovery [issues=200000] [repos=50000]
 */
const env = loadBackendEnvOrExit()
const c = buildContainer(env, { jobs: new MemoryJobQueue() })
c.flags = new MemoryFlags({ issues: true, repos: true, gsoc: true })
const app = createApp(c)
const nIssues = Number(process.argv[2] ?? 200_000)
const nRepos = Number(process.argv[3] ?? 50_000)

async function cleanup() {
  await c.db.execute(sql`delete from dq.issues where repo_owner like 'bench-%'`)
  await c.db.execute(sql`delete from dq.repos where owner like 'bench-%'`)
}

await cleanup()
console.log(`Seeding ${nRepos} repos and ${nIssues} issues…`)
await c.db.execute(sql`
  insert into dq.repos (id, full_name, owner, name, description, language, topics, license, stars, forks, open_issues, good_first_issues, archived, repo_created_at, pushed_at)
  select 9000000000 + g, 'bench-' || (g % 2000) || '/repo' || g, 'bench-' || (g % 2000), 'repo' || g, 'Benchmark repository ' || g,
         (array['TypeScript','Go','Python','Rust','Java','C++'])[1 + g % 6], array['topic' || (g % 50), 'cli'],
         (array['MIT','Apache-2.0','GPL-3.0'])[1 + g % 3], (random() * 100000)::int, (random() * 5000)::int, (random() * 300)::int,
         (g % 7 = 0)::int * (1 + g % 5), false, now() - (g % 4000) * interval '1 day', now() - (g % 400) * interval '1 day'
  from generate_series(1, ${nRepos}) g
`)
await c.db.execute(sql`
  insert into dq.issues (key, github_id, repo_full_name, repo_owner, repo_id, number, title, url, state, labels, difficulty, assignees, comments, linked_pr,
                         is_bounty, bounty_amount_cents, bounty_currency, bounty_confidence, sources, issue_created_at, issue_updated_at)
  select 'bench-' || (r % 2000) || '/repo' || r || '#' || g, null, 'bench-' || (r % 2000) || '/repo' || r, 'bench-' || (r % 2000), 9000000000 + r, g,
         'Benchmark issue ' || g || case when g % 9 = 0 then ' docs' else '' end, 'https://github.com/x/y/issues/' || g,
         case when g % 10 = 0 then 'closed' else 'open' end,
         case when g % 3 = 0 then array['good first issue'] when g % 5 = 0 then array['💎 Bounty'] else array['bug'] end,
         case when g % 3 = 0 then 'beginner' else null end, (g % 4 = 0)::int, g % 20, g % 6 = 0,
         g % 5 = 0, case when g % 5 = 0 then (g % 500 + 1) * 1000 end, case when g % 5 = 0 then 'USD' end, case when g % 5 = 0 then 0.9 end,
         array['issues:bench'], now() - (g % 365) * interval '1 day', now() - (g % 30) * interval '1 day'
  from (select g, 1 + (g * 7919) % ${nRepos} as r from generate_series(1, ${nIssues}) g) s
`)
await c.db.execute(sql`analyze dq.issues`)
await c.db.execute(sql`analyze dq.repos`)

const cases = [
  "/v1/issues",
  "/v1/issues?bounty=true&sort=amount",
  "/v1/issues?difficulty=beginner&unassigned=true",
  "/v1/issues?language=Go&minRepoStars=1000",
  "/v1/issues?label=good%20first%20issue&noLinkedPr=true&maxAgeDays=30",
  "/v1/issues?q=docs",
  "/v1/issues?bounty=true&minAmount=100&sort=amount&cursor=" + Buffer.from("200").toString("base64url"),
  "/v1/repos",
  "/v1/repos?language=Rust&sort=pushed",
  "/v1/repos?topic=topic7&minStars=1000",
  "/v1/repos?hasGoodFirstIssues=true&license=MIT",
  "/v1/repos?q=repo123",
]

const pct = (xs: number[], p: number) => xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)]
let worst = 0
for (const path of cases) {
  for (let i = 0; i < 3; i++) await app.request(path) // warm up
  const times: number[] = []
  for (let i = 0; i < 40; i++) {
    const t = performance.now()
    const res = await app.request(path)
    await res.arrayBuffer()
    if (res.status !== 200) throw new Error(`${path}: HTTP ${res.status}`)
    times.push(performance.now() - t)
  }
  const p95 = pct(times, 95)
  worst = Math.max(worst, p95)
  console.log(`${p95 < 300 ? "ok  " : "SLOW"} p50 ${pct(times, 50).toFixed(1).padStart(6)} ms  p95 ${p95.toFixed(1).padStart(6)} ms  ${path}`)
}
await cleanup()
await c.pool.end()
console.log(`Worst p95: ${worst.toFixed(1)} ms (budget 300 ms)`)
process.exit(worst < 300 ? 0 : 1)
