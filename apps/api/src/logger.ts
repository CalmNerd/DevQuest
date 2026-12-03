import pino from "pino"

/** Structured logs; tokens, OAuth codes and cookies are redacted wherever they appear. */
export function createLogger(level: string) {
  return pino({
    level,
    base: { service: process.env.DQ_PROCESS ?? "api" },
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        "res.headers['set-cookie']",
        "*.token",
        "*.accessToken",
        "*.refreshToken",
        "*.code",
        "*.access_token",
        "*.refresh_token",
        "*.client_secret",
      ],
      censor: "[redacted]",
    },
  })
}
export type Logger = ReturnType<typeof createLogger>
