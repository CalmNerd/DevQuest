import { choices, type Rng } from "../rng"
import type { Game } from "../engine"

const ALL = ["O(1)", "O(log n)", "O(n)", "O(n log n)", "O(n²)", "O(n³)", "O(2ⁿ)", "O(n + m)", "O(n · m)", "O(√n)"]

type Template = { tier: number; answer: string; code: (v: { a: string; i: string; j: string; k: string; f: string }) => string; why: string }

const T: Template[] = [
  { tier: 1, answer: "O(n)", why: "One pass over the input.", code: (v) => `function ${v.f}(${v.a}) {\n  let total = 0\n  for (let ${v.i} = 0; ${v.i} < ${v.a}.length; ${v.i}++) total += ${v.a}[${v.i}]\n  return total\n}` },
  { tier: 1, answer: "O(n²)", why: "A full loop inside a full loop.", code: (v) => `function ${v.f}(${v.a}) {\n  for (const x of ${v.a})\n    for (const y of ${v.a})\n      if (x + y === 0) return true\n  return false\n}` },
  { tier: 1, answer: "O(1)", why: "The work doesn't depend on the input size.", code: (v) => `function ${v.f}(${v.a}) {\n  return ${v.a}[0] + ${v.a}[${v.a}.length - 1]\n}` },
  { tier: 1, answer: "O(log n)", why: "The search range halves every step.", code: (v) => `function ${v.f}(${v.a}, t) {\n  let lo = 0, hi = ${v.a}.length - 1\n  while (lo <= hi) {\n    const mid = (lo + hi) >> 1\n    if (${v.a}[mid] === t) return mid\n    if (${v.a}[mid] < t) lo = mid + 1\n    else hi = mid - 1\n  }\n  return -1\n}` },
  { tier: 2, answer: "O(log n)", why: "The counter doubles, so the loop runs log₂ n times.", code: (v) => `function ${v.f}(n) {\n  let steps = 0\n  for (let ${v.i} = 1; ${v.i} < n; ${v.i} *= 2) steps++\n  return steps\n}` },
  { tier: 2, answer: "O(n log n)", why: "n iterations of a loop that doubles its counter.", code: (v) => `function ${v.f}(n) {\n  let c = 0\n  for (let ${v.i} = 0; ${v.i} < n; ${v.i}++)\n    for (let ${v.j} = 1; ${v.j} < n; ${v.j} *= 2) c++\n  return c\n}` },
  { tier: 2, answer: "O(n²)", why: "The inner loop runs n−1, n−2, … times: about n²/2 in total.", code: (v) => `function ${v.f}(${v.a}) {\n  let pairs = 0\n  for (let ${v.i} = 0; ${v.i} < ${v.a}.length; ${v.i}++)\n    for (let ${v.j} = ${v.i} + 1; ${v.j} < ${v.a}.length; ${v.j}++) pairs++\n  return pairs\n}` },
  { tier: 2, answer: "O(n + m)", why: "Two separate loops over two inputs.", code: (v) => `function ${v.f}(${v.a}, ${v.k}) {\n  const seen = new Set(${v.a})\n  let hits = 0\n  for (const x of ${v.k}) if (seen.has(x)) hits++\n  return hits\n}` },
  { tier: 2, answer: "O(n · m)", why: "A loop over one input inside a loop over the other.", code: (v) => `function ${v.f}(${v.a}, ${v.k}) {\n  let hits = 0\n  for (const x of ${v.a})\n    for (const y of ${v.k}) if (x === y) hits++\n  return hits\n}` },
  { tier: 2, answer: "O(n log n)", why: "Sorting dominates the single pass after it.", code: (v) => `function ${v.f}(${v.a}) {\n  const s = [...${v.a}].sort((x, y) => x - y)\n  for (let ${v.i} = 1; ${v.i} < s.length; ${v.i}++)\n    if (s[${v.i}] === s[${v.i} - 1]) return true\n  return false\n}` },
  { tier: 3, answer: "O(2ⁿ)", why: "Each call branches into two more calls.", code: (v) => `function ${v.f}(n) {\n  if (n < 2) return n\n  return ${v.f}(n - 1) + ${v.f}(n - 2)\n}` },
  { tier: 3, answer: "O(n³)", why: "Three nested loops over n.", code: (v) => `function ${v.f}(m) {\n  const n = m.length\n  for (let ${v.k} = 0; ${v.k} < n; ${v.k}++)\n    for (let ${v.i} = 0; ${v.i} < n; ${v.i}++)\n      for (let ${v.j} = 0; ${v.j} < n; ${v.j}++)\n        m[${v.i}][${v.j}] = Math.min(m[${v.i}][${v.j}], m[${v.i}][${v.k}] + m[${v.k}][${v.j}])\n}` },
  { tier: 3, answer: "O(√n)", why: "The loop stops once i² passes n.", code: (v) => `function ${v.f}(n) {\n  for (let ${v.i} = 2; ${v.i} * ${v.i} <= n; ${v.i}++)\n    if (n % ${v.i} === 0) return false\n  return n > 1\n}` },
  { tier: 3, answer: "O(n)", why: "Each element is pushed and popped at most once, so the inner while is amortised.", code: (v) => `function ${v.f}(${v.a}) {\n  const stack = [], out = []\n  for (let ${v.i} = ${v.a}.length - 1; ${v.i} >= 0; ${v.i}--) {\n    while (stack.length && stack.at(-1) <= ${v.a}[${v.i}]) stack.pop()\n    out[${v.i}] = stack.at(-1) ?? -1\n    stack.push(${v.a}[${v.i}])\n  }\n  return out\n}` },
  { tier: 3, answer: "O(log n)", why: "n is divided by 10 each step: one step per digit.", code: (v) => `function ${v.f}(n) {\n  let digits = 0\n  while (n > 0) { n = Math.floor(n / 10); digits++ }\n  return digits\n}` },
]

const names = (r: Rng) => ({
  a: r.pick(["arr", "nums", "items", "xs", "values"]),
  k: r.pick(["other", "ys", "rhs", "list"]),
  i: r.pick(["i", "p", "x1"]),
  j: r.pick(["j", "q", "x2"]),
  f: r.pick(["solve", "run", "count", "check", "compute", "scan"]),
})

export const bigO: Game = {
  code: "big-o",
  title: "Big-O quiz",
  description: "Read the code and pick its time complexity.",
  round(r, difficulty) {
    const t = r.pick(T.filter((x) => x.tier <= difficulty))
    const v = names(r)
    // Keep a, k, i, j distinct.
    if (v.i === v.j) v.j = "j"
    const { choices: ch, answer } = choices(r, t.answer, ALL)
    return { prompt: "What is the time complexity?", code: t.code(v), language: "javascript", choices: ch, answer, explanation: t.why }
  },
}
