/** Power level from total points. Level n costs 100 + 20n + 3n² points (carried over from the old app). */
export function powerProgress(points: number) {
  let level = 0
  let cumulative = 0
  for (;;) {
    const cost = 100 + 20 * level + 3 * level * level
    if (cumulative + cost > points || level >= 10000) break
    cumulative += cost
    level++
  }
  const nextLevelCost = 100 + 20 * level + 3 * level * level
  const pointsIntoLevel = Math.max(0, points - cumulative)
  return {
    level,
    pointsIntoLevel,
    nextLevelCost,
    pointsToNext: Math.max(0, nextLevelCost - pointsIntoLevel),
    progressPercent: Math.max(0, Math.min(100, Math.floor((pointsIntoLevel / nextLevelCost) * 100))),
  }
}
