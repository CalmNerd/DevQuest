/** Contribution calendar as a static SVG grid (server-rendered, no client JS). */
export function Heatmap({ days, from, to }: { days: { date: string; count: number }[]; from: string; to: string }) {
  const counts = new Map(days.map((d) => [d.date, d.count]))
  const start = new Date(`${from}T00:00:00Z`)
  start.setUTCDate(start.getUTCDate() - start.getUTCDay())
  const end = new Date(`${to}T00:00:00Z`)
  const cells: { x: number; y: number; date: string; count: number }[] = []
  for (let d = new Date(start), i = 0; d <= end; d.setUTCDate(d.getUTCDate() + 1), i++) {
    const date = d.toISOString().slice(0, 10)
    if (date < from) continue
    cells.push({ x: Math.floor(i / 7), y: d.getUTCDay(), date, count: counts.get(date) ?? 0 })
  }
  const max = Math.max(1, ...cells.map((c) => c.count))
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
  const fills = ['var(--muted)', '#9be9a8', '#40c463', '#30a14e', '#216e39']
  const weeks = (cells.at(-1)?.x ?? 0) + 1
  return (
    <svg viewBox={`0 0 ${weeks * 13} ${7 * 13}`} className="h-auto w-full" role="img" aria-label="Contribution calendar">
      {cells.map((c) => (
        <rect key={c.date} x={c.x * 13} y={c.y * 13} width={11} height={11} rx={2} fill={fills[level(c.count)]}>
          <title>{`${c.count} contributions on ${c.date}`}</title>
        </rect>
      ))}
    </svg>
  )
}
