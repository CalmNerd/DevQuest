import type { ErrorCode } from "@devquest/contracts"

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
  }
}

export const unauthenticated = () => new ApiError(401, "unauthenticated", "Sign in required")
export const forbidden = (m = "Not allowed") => new ApiError(403, "forbidden", m)
export const notFound = (m = "Not found") => new ApiError(404, "not_found", m)
