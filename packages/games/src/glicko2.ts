/**
 * Glicko-2 (Glickman, 2012). Ratings on the familiar 1500 scale; the update runs on the
 * internal scale. One rating period per match keeps it simple for 1v1 duels.
 */
export interface Rating {
  rating: number
  rd: number
  vol: number
}

export const DEFAULT_RATING: Rating = { rating: 1500, rd: 350, vol: 0.06 }
const SCALE = 173.7178
const TAU = 0.5
const EPS = 0.000001

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI))
const E = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)))

/** New rating after games against opponents; score is 1 (win), 0.5 (draw) or 0 (loss). */
export function updateRating(player: Rating, games: { opponent: Rating; score: number }[]): Rating {
  const mu = (player.rating - 1500) / SCALE
  const phi = player.rd / SCALE
  if (!games.length) {
    const phiStar = Math.sqrt(phi * phi + player.vol * player.vol)
    return { ...player, rd: Math.min(350, phiStar * SCALE) }
  }
  const opp = games.map((x) => ({ mu: (x.opponent.rating - 1500) / SCALE, phi: x.opponent.rd / SCALE, s: x.score }))
  const v = 1 / opp.reduce((sum, o) => sum + g(o.phi) ** 2 * E(mu, o.mu, o.phi) * (1 - E(mu, o.mu, o.phi)), 0)
  const delta = v * opp.reduce((sum, o) => sum + g(o.phi) * (o.s - E(mu, o.mu, o.phi)), 0)

  // Volatility by the Illinois algorithm.
  const a = Math.log(player.vol ** 2)
  const f = (x: number) => (Math.exp(x) * (delta ** 2 - phi ** 2 - v - Math.exp(x))) / (2 * (phi ** 2 + v + Math.exp(x)) ** 2) - (x - a) / TAU ** 2
  let A = a
  let B: number
  if (delta ** 2 > phi ** 2 + v) B = Math.log(delta ** 2 - phi ** 2 - v)
  else {
    let k = 1
    while (f(a - k * TAU) < 0) k++
    B = a - k * TAU
  }
  let fA = f(A)
  let fB = f(B)
  while (Math.abs(B - A) > EPS) {
    const C = A + ((A - B) * fA) / (fB - fA)
    const fC = f(C)
    if (fC * fB <= 0) {
      A = B
      fA = fB
    } else fA = fA / 2
    B = C
    fB = fC
  }
  const vol = Math.exp(A / 2)
  const phiStar = Math.sqrt(phi ** 2 + vol ** 2)
  const phiNew = 1 / Math.sqrt(1 / phiStar ** 2 + 1 / v)
  const muNew = mu + phiNew ** 2 * opp.reduce((sum, o) => sum + g(o.phi) * (o.s - E(mu, o.mu, o.phi)), 0)
  return { rating: muNew * SCALE + 1500, rd: phiNew * SCALE, vol }
}

/** Both sides of one duel. scoreA is 1, 0.5 or 0. */
export function rateDuel(a: Rating, b: Rating, scoreA: number): { a: Rating; b: Rating } {
  return { a: updateRating(a, [{ opponent: b, score: scoreA }]), b: updateRating(b, [{ opponent: a, score: 1 - scoreA }]) }
}
