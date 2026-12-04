import { choices } from "../rng"
import type { Game } from "../engine"

/** [code, meaning, tier]: tier 1 = everyday, 3 = obscure. */
const CODES: [number, string, number][] = [
  [200, "OK", 1], [201, "Created", 1], [204, "No Content", 1], [301, "Moved Permanently", 1], [302, "Found", 2],
  [304, "Not Modified", 1], [400, "Bad Request", 1], [401, "Unauthorized", 1], [403, "Forbidden", 1], [404, "Not Found", 1],
  [405, "Method Not Allowed", 2], [409, "Conflict", 2], [410, "Gone", 2], [418, "I'm a teapot", 2], [422, "Unprocessable Content", 2],
  [429, "Too Many Requests", 1], [500, "Internal Server Error", 1], [502, "Bad Gateway", 1], [503, "Service Unavailable", 1], [504, "Gateway Timeout", 2],
  [100, "Continue", 3], [101, "Switching Protocols", 2], [202, "Accepted", 2], [206, "Partial Content", 2], [207, "Multi-Status", 3],
  [303, "See Other", 3], [307, "Temporary Redirect", 2], [308, "Permanent Redirect", 2], [406, "Not Acceptable", 3], [407, "Proxy Authentication Required", 3],
  [408, "Request Timeout", 2], [411, "Length Required", 3], [412, "Precondition Failed", 3], [413, "Content Too Large", 2], [414, "URI Too Long", 3],
  [415, "Unsupported Media Type", 2], [416, "Range Not Satisfiable", 3], [425, "Too Early", 3], [426, "Upgrade Required", 3], [428, "Precondition Required", 3],
  [431, "Request Header Fields Too Large", 3], [451, "Unavailable For Legal Reasons", 3], [501, "Not Implemented", 2], [505, "HTTP Version Not Supported", 3], [511, "Network Authentication Required", 3],
]

export const httpStatus: Game = {
  code: "http-status",
  title: "HTTP status codes",
  description: "Match status codes to what they mean.",
  round(r, difficulty) {
    const pool = CODES.filter(([, , tier]) => tier <= difficulty)
    const [code, meaning] = r.pick(pool)
    // Distractors from the same class (4xx with 4xx) are harder than random ones.
    const sameClass = CODES.filter(([c]) => Math.floor(c / 100) === Math.floor(code / 100) && c !== code)
    const others = difficulty >= 2 && sameClass.length >= 3 ? sameClass : CODES.filter(([c]) => c !== code)
    if (r.next() < 0.5) {
      const { choices: ch, answer } = choices(r, meaning, others.map(([, m]) => m))
      return { prompt: `What does HTTP ${code} mean?`, choices: ch, answer, explanation: `${code} ${meaning}` }
    }
    const { choices: ch, answer } = choices(r, String(code), others.map(([c]) => String(c)))
    return { prompt: `Which status code is “${meaning}”?`, choices: ch, answer, explanation: `${code} ${meaning}` }
  },
}
