import { z, type ZodTypeAny } from "zod"
import { errorBody, routes, type ErrorBody, type RouteContract, type Routes } from "@devquest/contracts"

type Infer<T> = T extends ZodTypeAny ? z.infer<T> : never
type Input<T> = T extends ZodTypeAny ? z.input<T> : never

/** A contract field that is set to a real schema (not left as the ZodUndefined default). */
type Field<T> = NonNullable<T> extends z.ZodUndefined ? undefined : NonNullable<T>

type CallArgs<R extends RouteContract> = (Field<R["params"]> extends ZodTypeAny ? { params: Input<Field<R["params"]>> } : { params?: undefined }) &
  (Field<R["query"]> extends ZodTypeAny ? { query?: Input<Field<R["query"]>> } : { query?: undefined }) &
  (Field<R["body"]> extends ZodTypeAny ? { body?: Input<Field<R["body"]>> } : { body?: undefined })

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ErrorBody["error"],
  ) {
    super(body.message)
  }
  get code() {
    return this.body.code
  }
}

export interface ApiClientOptions {
  /** '' in the browser (same origin, through the /api/v1 proxy); API_ORIGIN on the server. */
  baseUrl: string
  /** Path prefix: '/api/v1' through the web proxy, '/v1' when calling the API directly. */
  prefix?: string
  /** Server components pass the session id read from the incoming cookie. */
  sessionId?: string
  headers?: Record<string, string>
  fetch?: typeof fetch
  /** Next.js fetch options (revalidate, tags) for server components. */
  next?: { revalidate?: number | false; tags?: string[] }
}

function buildPath(template: string, params: Record<string, string> | undefined) {
  return template.replace(/:([A-Za-z_]+)/g, (_, key: string) => {
    const value = params?.[key]
    if (value === undefined) throw new Error(`Missing path param ${key}`)
    return encodeURIComponent(value)
  })
}

/** Typed client generated from the shared zod contracts. */
export function createApiClient(opts: ApiClientOptions) {
  const f = opts.fetch ?? fetch
  async function call<K extends keyof Routes>(name: K, args: CallArgs<Routes[K]> = {} as CallArgs<Routes[K]>): Promise<Infer<Routes[K]["response"]>> {
    const route = routes[name] as RouteContract
    const a = args as { params?: Record<string, string>; query?: Record<string, unknown>; body?: unknown }
    const url = new URL(`${opts.prefix ?? "/api/v1"}${buildPath(route.path, a.params)}`, opts.baseUrl || "http://same-origin.invalid")
    if (a.query) for (const [k, v] of Object.entries(a.query)) if (v !== undefined) url.searchParams.set(k, String(v))
    const headers: Record<string, string> = { Accept: "application/json", ...opts.headers }
    if (a.body !== undefined) headers["Content-Type"] = "application/json"
    if (opts.sessionId) headers.Authorization = `Session ${opts.sessionId}`
    const target = opts.baseUrl ? url.toString() : `${url.pathname}${url.search}`
    const res = await f(target, {
      method: route.method,
      headers,
      body: a.body !== undefined ? JSON.stringify(a.body) : undefined,
      credentials: "same-origin",
      ...(opts.next ? { next: opts.next } : {}),
    } as RequestInit)
    const json = res.status === 204 ? undefined : await res.json().catch(() => undefined)
    if (!res.ok) {
      const parsed = errorBody.safeParse(json)
      throw new ApiError(res.status, parsed.success ? parsed.data.error : { code: "internal", message: `HTTP ${res.status}` })
    }
    return route.response.parse(json) as Infer<Routes[K]["response"]>
  }
  return { call }
}

export type ApiClient = ReturnType<typeof createApiClient>
