import { z } from "zod"
import { defineRoute } from "./http"

export const meUser = z.object({
  id: z.string().uuid(),
  githubId: z.number(),
  login: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  role: z.enum(["user", "admin"]),
  githubStatus: z.enum(["active", "needs_reauth", "revoked", "missing"]),
  sync: z.object({
    lastFullSync: z.string().nullable(),
    lastIncremental: z.string().nullable(),
    error: z.string().nullable(),
  }),
})
export type MeUser = z.infer<typeof meUser>

export const feature = z.object({ key: z.string(), enabled: z.boolean() })

export const jobRun = z.object({
  id: z.string(),
  job: z.string(),
  status: z.enum(["running", "succeeded", "failed"]),
  attempt: z.number(),
  startedAt: z.string(),
  durationMs: z.number().nullable(),
  error: z.string().nullable(),
})

export const profileSummary = z.object({
  login: z.string(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  syncedAt: z.string().nullable(),
  followers: z.number(),
  stars: z.number(),
  repos: z.number(),
  stats: z.record(z.unknown()).nullable(),
  topLanguages: z.array(z.object({ name: z.string(), bytes: z.number() })),
})

export const contributionDay = z.object({ date: z.string(), count: z.number() })

/**
 * Route map, first version. Auth's start/callback are browser redirects, not JSON, so they
 * are listed for documentation and access control only.
 */
export const routes = {
  authStart: defineRoute({ method: "GET", path: "/auth/github/start", access: "public", query: z.object({ return: z.string().optional() }), response: z.void() }),
  authCallback: defineRoute({ method: "GET", path: "/auth/github/callback", access: "public", query: z.object({ code: z.string().optional(), state: z.string().optional() }), response: z.void() }),
  logout: defineRoute({ method: "POST", path: "/auth/logout", access: "user", response: z.object({ ok: z.literal(true) }) }),
  me: defineRoute({ method: "GET", path: "/me", access: "user", response: z.object({ user: meUser }) }),
  meSync: defineRoute({ method: "POST", path: "/me/sync", access: "user", response: z.object({ queued: z.boolean() }) }),

  user: defineRoute({ method: "GET", path: "/users/:login", access: "public", params: z.object({ login: z.string().min(1).max(39) }), response: z.object({ profile: profileSummary }) }),
  userContributions: defineRoute({
    method: "GET",
    path: "/users/:login/contributions",
    access: "public",
    params: z.object({ login: z.string().min(1).max(39) }),
    query: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
    response: z.object({ days: z.array(contributionDay) }),
  }),

  features: defineRoute({ method: "GET", path: "/features", access: "public", response: z.object({ features: z.array(feature) }) }),

  adminJobs: defineRoute({ method: "GET", path: "/admin/jobs", access: "admin", response: z.object({ jobs: z.array(z.string()), runs: z.array(jobRun) }) }),
  adminRunJob: defineRoute({
    method: "POST",
    path: "/admin/jobs/:name/run",
    access: "admin",
    params: z.object({ name: z.string() }),
    body: z.record(z.unknown()).optional(),
    response: z.object({ jobId: z.string().nullable() }),
  }),
  adminFlags: defineRoute({ method: "GET", path: "/admin/flags", access: "admin", response: z.object({ flags: z.array(feature.extend({ description: z.string().nullable().optional() })) }) }),
  adminSetFlag: defineRoute({ method: "PATCH", path: "/admin/flags", access: "admin", body: z.object({ key: z.string().min(1), enabled: z.boolean() }), response: z.object({ ok: z.literal(true) }) }),
} as const

export type Routes = typeof routes
export type RouteName = keyof Routes
