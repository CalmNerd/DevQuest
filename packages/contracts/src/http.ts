import { z, type ZodTypeAny } from "zod"

/** Every route declares who may call it; the API router enforces it, so an unprotected route can't be written by accident. */
export type Access = "public" | "user" | "admin"

export interface RouteContract<
  Method extends "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  Params extends ZodTypeAny = ZodTypeAny,
  Query extends ZodTypeAny = ZodTypeAny,
  Body extends ZodTypeAny = ZodTypeAny,
  Response extends ZodTypeAny = ZodTypeAny,
> {
  method: Method
  /** Path under /v1, with :params, e.g. '/users/:login'. */
  path: string
  access: Access
  params?: Params
  query?: Query
  body?: Body
  response: Response
  /** Feature flag that must be on, if any. */
  feature?: string
}

export function defineRoute<
  M extends RouteContract["method"],
  P extends ZodTypeAny = z.ZodUndefined,
  Q extends ZodTypeAny = z.ZodUndefined,
  B extends ZodTypeAny = z.ZodUndefined,
  R extends ZodTypeAny = ZodTypeAny,
>(route: RouteContract<M, P, Q, B, R>) {
  return route
}

export const errorCodes = [
  "bad_request",
  "unauthenticated",
  "forbidden",
  "not_found",
  "needs_reauth",
  "rate_limited",
  "feature_disabled",
  "conflict",
  "internal",
] as const
export type ErrorCode = (typeof errorCodes)[number]

/** The one error shape every endpoint returns. */
export const errorBody = z.object({
  error: z.object({ code: z.enum(errorCodes), message: z.string(), details: z.unknown().optional() }),
})
export type ErrorBody = z.infer<typeof errorBody>

/** Cursor pagination everywhere; limit capped at 100. */
export const pageQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const page = <T extends ZodTypeAny>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() })
