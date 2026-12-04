import { choices, type Rng } from "../rng"
import type { Game } from "../engine"

/** console.log formatting for the values these templates produce. */
function show(v: unknown): string {
  if (Array.isArray(v)) return `[ ${v.map((x) => (typeof x === "string" ? `'${x}'` : String(x))).join(", ")} ]`
  return String(v)
}

type Made = { code: string; out: unknown; wrong: unknown[]; why: string }

const near = (n: number, r: Rng) => [n + 1, n - 1, n + r.int(2, 5), n * 2, -n].filter((x) => x !== n)

const TEMPLATES: { tier: number; make: (r: Rng) => Made }[] = [
  {
    tier: 1,
    make: (r) => {
      const [a, b, c] = [r.int(2, 9), r.int(2, 9), r.int(2, 9)]
      return { code: `console.log(${a} + ${b} * ${c})`, out: a + b * c, wrong: [(a + b) * c, ...near(a + b * c, r)], why: "Multiplication binds tighter than addition." }
    },
  },
  {
    tier: 1,
    make: (r) => {
      const xs = Array.from({ length: 5 }, () => r.int(1, 12))
      const k = r.int(2, 4)
      const t = r.int(8, 20)
      const out = xs.map((x) => x * k).filter((x) => x > t).length
      return { code: `const xs = [${xs.join(", ")}]\nconsole.log(xs.map(x => x * ${k}).filter(x => x > ${t}).length)`, out, wrong: [0, 1, 2, 3, 4, 5].filter((n) => n !== out), why: `Doubled values over ${t}: ${xs.map((x) => x * k).filter((x) => x > t).join(", ") || "none"}.` }
    },
  },
  {
    tier: 1,
    make: (r) => {
      const xs = Array.from({ length: 4 }, () => r.int(1, 9))
      const init = r.int(0, 5)
      const out = xs.reduce((s, x) => s + x, init)
      return { code: `console.log([${xs.join(", ")}].reduce((sum, x) => sum + x, ${init}))`, out, wrong: [out - init, ...near(out, r)], why: `${init} + ${xs.join(" + ")} = ${out}.` }
    },
  },
  {
    tier: 1,
    make: (r) => {
      const w = r.pick(["devquest", "github", "commit", "rebase", "branch", "deploy"])
      const out = [...w].reverse().join("")
      return { code: `console.log([..."${w}"].reverse().join(""))`, out, wrong: [w, out.toUpperCase(), w.slice(1) + w[0], [...w].sort().join("")], why: "Spread into characters, reverse, join." }
    },
  },
  {
    tier: 2,
    make: (r) => {
      const w = r.pick(["javascript", "typescript", "webassembly", "postgresql"])
      const s = r.int(1, 3)
      const e = r.int(5, 8)
      const out = w.slice(s, e)
      return { code: `console.log("${w}".slice(${s}, ${e}))`, out, wrong: [w.slice(s, e + 1), w.slice(s - 1, e), w.slice(s + 1, e + 1), w.substring(s, s + e)], why: "slice(start, end) excludes end." }
    },
  },
  {
    tier: 2,
    make: (r) => {
      const n = r.int(3, 6)
      const out = Array.from({ length: n }, (_, i) => i * i)
      return { code: `console.log(Array.from({ length: ${n} }, (_, i) => i * i))`, out, wrong: [out.slice(1).concat(n * n), Array.from({ length: n }, (_, i) => (i + 1) * (i + 1)), Array.from({ length: n }, (_, i) => i * 2)], why: "Indexes 0…n−1, squared." }
    },
  },
  {
    tier: 2,
    make: (r) => {
      const a = r.int(2, 9)
      const b = r.int(2, 9)
      return { code: `let x = ${a}\nconst y = x++ + ++x\nconsole.log(y, x)`, out: `${a + a + 2} ${a + 2}`, wrong: [`${a + a + 1} ${a + 2}`, `${a + a + 2} ${a + 1}`, `${a + a} ${a + 2}`, `${a + b} ${a}`], why: `x++ gives ${a} then x is ${a + 1}; ++x makes it ${a + 2}.` }
    },
  },
  {
    tier: 2,
    make: (r) => {
      const xs = r.shuffle([3, 10, 1, 25, 7]).slice(0, 4)
      const out = [...xs].map(String).sort()
      return { code: `console.log([${xs.join(", ")}].sort())`, out: show(out.map(Number)), wrong: [show([...xs].sort((a, b) => a - b)), show([...xs].sort((a, b) => b - a)), show(xs)], why: "Default sort compares values as strings." }
    },
  },
  ...(
    [
      ["typeof null", "object", ["null", "undefined", "number"], "A historical bug kept for compatibility."],
      ["0.1 + 0.2 === 0.3", "false", ["true", "undefined", "TypeError"], "Binary floating point can't represent 0.1 or 0.2 exactly."],
      ['"5" - 2', "3", ["52", "NaN", "7"], "- converts strings to numbers."],
      ['"5" + 2', "52", ["7", "3", "NaN"], "+ with a string concatenates."],
      ["[] + []", "", ["[]", "0", "undefined"], "Both arrays become empty strings."],
      ["NaN === NaN", "false", ["true", "NaN", "undefined"], "NaN is never equal to anything, itself included."],
      ["typeof NaN", "number", ["NaN", "undefined", "object"], "NaN is a numeric value."],
      ['parseInt("08px")', "8", ["NaN", "0", "8px"], "parseInt stops at the first non-digit."],
      ['Number("")', "0", ["NaN", "undefined", "null"], "An empty string converts to 0."],
      ["[1, 2, 3] + ''", "1,2,3", ["[1, 2, 3]", "123", "1 2 3"], "Arrays stringify with commas."],
      ["Boolean([])", "true", ["false", "undefined", "0"], "Every object, including an empty array, is truthy."],
      ["null ?? 'x' || 'y'", "SyntaxError", ["x", "y", "null"], "?? can't be mixed with || without parentheses."],
    ] as [string, string, string[], string][]
  ).map(([expr, out, wrong, why]) => ({ tier: 3, make: () => ({ code: `console.log(${expr})`, out, wrong, why }) })),
]

export const guessOutput: Game = {
  code: "guess-output",
  title: "Guess the output",
  description: "What does this JavaScript print?",
  round(r, difficulty) {
    const pool = TEMPLATES.filter((t) => t.tier <= difficulty)
    // Hard mode leans on quirks; easier modes on arithmetic and array methods.
    const t = difficulty === 3 && r.next() < 0.6 ? r.pick(TEMPLATES.filter((x) => x.tier === 3)) : r.pick(pool)
    const m = t.make(r)
    const fmt = (v: unknown) => (typeof v === "string" ? v : show(v))
    const out = fmt(m.out)
    const { choices: ch, answer } = choices(r, out, m.wrong.map(fmt).filter((w) => w !== out))
    return { prompt: "What does this print?", code: m.code, language: "javascript", choices: ch.map((c) => (c === "" ? "(empty string)" : c)), answer, explanation: m.why }
  },
}
