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

```bash
corepack enable
pnpm install
docker compose up -d postgres          # or any Postgres 16
cp apps/api/.env.example apps/api/.env  # fill in SESSION_SECRET, TOKEN_KEYS, GitHub App (API, worker and migrate all read it)
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate
pnpm --filter @devquest/api dev        # http://localhost:4000
pnpm --filter @devquest/worker dev
pnpm --filter @devquest/web dev        # http://localhost:3000/me
```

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
