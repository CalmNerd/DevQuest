# DevQuest

Gamified GitHub profiles: leaderboards, issues and bounties, top repos, GSoC prep, tech games and share cards. Product docs live in [docs/README.md](docs/README.md).

The codebase is mid-way through the re-architecture plan. Phase 1 adds the new stack next to the current app; old code is deleted as each replacement goes live (phases 2–3).

## Layout

```
apps/
  web/        Next.js frontend. Talks to the API only (through /api/v1). Still hosts the legacy app until phase 3.
  api/        Hono API: auth and sessions, REST /v1, token broker. Also holds the worker entry point.
  worker/     Job consumers and schedules. Same codebase and image as the API, separate process.
packages/
  config/     Backend env, parsed with zod at boot. Exits on missing or weak secrets.
  contracts/  zod route contracts shared by API and web (access level per route).
  api-client/ Typed client generated from the contracts.
  core/       Pure logic: levels, streaks, points rules, periods. No I/O.
  db/         Drizzle schema v2 (Postgres schema "dq") and committed migrations.
  github/     Token broker: the only place GitHub tokens are decrypted.
  ports/      Interfaces (JobQueue, Cache, Flags, Leaderboard, ...) and their contract test suites.
  adapters/   One package per vendor: jobs-pgboss, jobs-memory, cache-memory, cache-upstash,
              flags-db, flags-memory, leaderboard-postgres, leaderboard-memory.
```

Rules: `apps/web` may import only `contracts` and `api-client` from the workspace (enforced by ESLint). Feature code depends on ports; only `apps/api/src/composition-root.ts` wires adapters, chosen by `*_DRIVER` env vars. Every adapter passes the port's shared contract suite.

## Run it locally

Needs Node 22+, pnpm 9 (via corepack) and Postgres 16. Redis is not needed.

```bash
corepack enable
pnpm install
docker compose up -d postgres            # or any Postgres 16 (user/password/db: dq/dq/devquest)
cp apps/api/.env.example apps/api/.env    # API, worker, migrate and seed all read this file
#   SESSION_SECRET=$(openssl rand -hex 32)
#   TOKEN_KEYS=1:$(openssl rand -hex 32)
#   GITHUB_APP_CLIENT_ID / GITHUB_APP_CLIENT_SECRET from your GitHub App
#   ADMIN_GITHUB_IDS=<your numeric GitHub id> for /admin
#   FLAG_PROFILE=on FLAG_LEADERBOARD=on FLAG_CARDS=on FLAG_ISSUES=on FLAG_REPOS=on FLAG_GSOC=on FLAG_GAMES=on
#     (features start off; or turn them on later in /admin)
echo "API_ORIGIN=http://localhost:4000" > apps/web/.env.local
pnpm db:migrate
pnpm --filter @devquest/api seed:gsoc     # GSoC orgs and projects from data/gsoc
pnpm --filter @devquest/api dev           # API on http://localhost:4000
pnpm --filter @devquest/worker dev        # jobs and schedules (pg-boss)
pnpm --filter @devquest/web dev           # http://localhost:3000
```

Then sign in at http://localhost:3000/me. Games are at /games, GSoC prep at /gsoc/prep, and issues and repos at /issues and /repositories. Issue and repo crawls run on the app's installation tokens (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_PUBLIC_INSTALLATIONS`). Without them those lists stay empty, and everything else works. To run a job now, use /admin (Jobs).

GitHub App setup: callback URL `<web origin>/api/v1/auth/github/callback`, "Expire user authorization tokens" on, read-only permissions.

## Checks

```bash
TEST_DATABASE_URL=postgresql://dq:dq@localhost:5432/devquest pnpm test   # unit, port contracts, API on Postgres
pnpm lint && pnpm typecheck && pnpm build
pnpm --filter @devquest/db check:drift   # schema and committed migrations agree
```

## Deploy

- Web: Vercel, root `apps/web`. Env: `API_ORIGIN`, optional `PROXY_SECRET`, plus the legacy app's env until phase 3.
- API and worker: one image (`Dockerfile`), two commands. Run `pnpm --filter @devquest/db migrate` as the release step before the API starts.
