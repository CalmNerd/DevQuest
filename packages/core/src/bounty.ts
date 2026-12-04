/**
 * Bounty parser: finds an amount and currency in labels, titles and bot comments, with a
 * confidence score. Pure, so every source shares it and it is easy to test.
 */

export interface ParsedBounty {
  amountCents: number
  currency: string
  confidence: number
}

export interface BountyText {
  text: string
  kind: "label" | "title" | "comment" | "platform"
}

const SYMBOLS: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "₹": "INR" }
const CODES = ["USD", "EUR", "GBP", "INR", "USDC", "USDT"]

/** How much to trust a match by where it came from. A bounty label beats a number in a title. */
const KIND_WEIGHT: Record<BountyText["kind"], number> = { platform: 1, label: 0.9, comment: 0.8, title: 0.6 }

// $1,500 | $ 50 | $1.5k | 💎 $200 | €300 | 300 USD | USD 300 | 1k USDC
const SYMBOL_FIRST = /([$€£₹])\s?(\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d+)?)\s?(k)?\b/i
const CODE_AFTER = new RegExp(`\\b(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s?(k)?\\s?(${CODES.join("|")})\\b`, "i")
const CODE_BEFORE = new RegExp(`\\b(${CODES.join("|")})\\s?(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s?(k)?\\b`, "i")
const BOUNTY_WORD = /bount(y|ies)|reward|💎|💰|algora|opire|polar/i

function toCents(raw: string, k: string | undefined): number | null {
  const n = Number(raw.replace(/[,\s]/g, ""))
  if (!Number.isFinite(n) || n <= 0) return null
  const value = k ? n * 1000 : n
  if (value > 1_000_000) return null // a typo or a year, not a bounty
  return Math.round(value * 100)
}

function matchOne(text: string): { amountCents: number; currency: string } | null {
  let m = SYMBOL_FIRST.exec(text)
  if (m) {
    const cents = toCents(m[2], m[3])
    if (cents) return { amountCents: cents, currency: SYMBOLS[m[1]] }
  }
  m = CODE_AFTER.exec(text)
  if (m) {
    const cents = toCents(m[1], m[2])
    if (cents) return { amountCents: cents, currency: m[3].toUpperCase().replace(/^USD[CT]$/, "USD") }
  }
  m = CODE_BEFORE.exec(text)
  if (m) {
    const cents = toCents(m[2], m[3])
    if (cents) return { amountCents: cents, currency: m[1].toUpperCase().replace(/^USD[CT]$/, "USD") }
  }
  return null
}

/** Best bounty among the texts, or null. Agreement between sources raises confidence. */
export function parseBounty(texts: BountyText[]): ParsedBounty | null {
  const found: (ParsedBounty & { kind: BountyText["kind"] })[] = []
  for (const t of texts) {
    const m = matchOne(t.text)
    if (!m) continue
    let confidence = KIND_WEIGHT[t.kind]
    // A bare amount in a title or comment without any bounty wording is weak evidence.
    if ((t.kind === "title" || t.kind === "comment") && !BOUNTY_WORD.test(t.text)) confidence *= 0.5
    found.push({ ...m, confidence, kind: t.kind })
  }
  if (!found.length) return null
  found.sort((a, b) => b.confidence - a.confidence)
  const best = found[0]
  const agreeing = found.filter((f) => f !== best && f.amountCents === best.amountCents && f.currency === best.currency).length
  const confidence = Math.min(1, best.confidence + 0.1 * agreeing)
  return { amountCents: best.amountCents, currency: best.currency, confidence: Math.round(confidence * 100) / 100 }
}

/** Labels that mark an issue as a bounty even when no amount is given. */
export function hasBountyLabel(labels: string[]): boolean {
  return labels.some((l) => BOUNTY_WORD.test(l) || /^\$\d/.test(l))
}
