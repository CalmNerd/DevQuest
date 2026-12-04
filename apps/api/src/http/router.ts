import type { Context, Hono } from "hono"
import type { z, ZodTypeAny } from "zod"
import type { RouteContract } from "@devquest/contracts"
import type { User } from "@devquest/db"
import type { Container } from "../composition-root"
import { ApiError, forbidden, unauthenticated } from "./errors"
import { readSessionId, resolveUser } from "./session"

export type AppEnv = { Variables: { requestId: string; user: User | null; sessionId: string | null } }

type Out<T> = T extends ZodTypeAny ? z.infer<T> : undefined

export interface Handled<R extends RouteContract> {
  ctx: Context<AppEnv>
  user: R["access"] extends "public" ? User | null : User
  params: Out<NonNullable<R["params"]>>
  query: Out<NonNullable<R["query"]>>
  body: Out<NonNullable<R["body"]>>
}

/**
 * Mounts a contract on the app. Access level, feature flag and input validation are applied
 * here from the contract itself, so a handler can't forget them.
 */
export function mount<R extends RouteContract>(
  app: Hono<AppEnv>,
  c: Container,
  route: R,
  handler: (h: Handled<R>) => Promise<Out<R["response"]> | Response>,
) {
  const method = route.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete"
  app[method](`/v1${route.path}`, async (ctx) => {
    const sessionId = readSessionId(ctx, c)
    const user = await resolveUser(c, sessionId)
    ctx.set("user", user)
    ctx.set("sessionId", sessionId)

    if (route.access !== "public" && !user) throw unauthenticated()
    if (route.access === "admin" && user?.role !== "admin") throw forbidden("Admin access required")
    if (route.feature && !(await c.flags.isEnabled(route.feature))) throw new ApiError(404, "feature_disabled", `Feature ${route.feature} is disabled`)

    const params = route.params ? route.params.parse(ctx.req.param()) : undefined
    const query = route.query ? route.query.parse(ctx.req.query()) : undefined
    let body: unknown
    if (route.body) {
      const raw = await ctx.req.text()
      body = route.body.parse(raw ? JSON.parse(raw) : undefined)
    }
    const result = await handler({ ctx, user: user as Handled<R>["user"], params, query, body } as Handled<R>)
    if (result instanceof Response) return result
    return ctx.json(route.response.parse(result) as object)
  })
}
