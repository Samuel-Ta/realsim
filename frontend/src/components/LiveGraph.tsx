// A graph of solver output against time, linked to the playback clock: the cursor is the current
// simulation time, and each dot is read from the series at that time. Every plotted value comes from
// the scene graph (GraphDefinition); the renderer only maps numbers to pixels.

import type { GraphDefinition, Quantity } from '../scene/SceneGraph'

// palette keys used by the families (visual only)
const SERIES_COLORS: Record<string, string> = {
  heavy: '#c9d4e0',
  light: '#ff8a3d',
  velocity: '#4da3ff',
  acceleration: '#ffd23f',
}

const W = 640
const H = 220
const PAD = { l: 44, r: 14, t: 12, b: 32 }

/** Round tick steps (1, 2, 5 × 10ⁿ) covering [0, max]. */
function ticks(max: number, n = 4): number[] {
  if (!(max > 0)) return [0]
  const raw = max / n
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Number(v.toPrecision(6)))
  return out
}

/** Linear interpolation of a series at time t (the series is the solver's samples). */
function valueAt(ts: number[], ys: number[], t: number): number {
  if (t <= ts[0]) return ys[0]
  if (t >= ts[ts.length - 1]) return ys[ys.length - 1]
  let lo = 0
  let hi = ts.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (ts[mid] <= t) lo = mid
    else hi = mid
  }
  const u = (t - ts[lo]) / (ts[hi] - ts[lo])
  return ys[lo] + u * (ys[hi] - ys[lo])
}

export function LiveGraph({ graph, now, quantities, onSeek }: { graph: GraphDefinition; now: number; quantities: Map<string, Quantity>; onSeek?: (t: number) => void }) {
  const tMax = Math.max(...graph.series.map((s) => s.t[s.t.length - 1] ?? 0), 1e-6)
  const guideMax = Math.max(0, ...graph.guides.map((g) => g.y))
  const yMax = Math.max(...graph.series.flatMap((s) => s.y), guideMax) * 1.08 || 1
  const x = (t: number) => PAD.l + (t / tMax) * (W - PAD.l - PAD.r)
  const y = (v: number) => H - PAD.b - (v / yMax) * (H - PAD.t - PAD.b)
  const tt = Math.min(Math.max(now, 0), tMax)
  const seek = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSeek || e.buttons !== 1) return
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    onSeek(Math.min(Math.max(((px - PAD.l) / (W - PAD.l - PAD.r)) * tMax, 0), tMax))
  }
  return (
    <figure className="live-graph" aria-label={graph.title}>
      <figcaption>
        <strong>{graph.title}</strong>
        <span className="legend">
          {graph.series.map((s) => (
            <span key={s.id}>
              <svg width="18" height="8" aria-hidden>
                <line x1="0" y1="4" x2="18" y2="4" stroke={SERIES_COLORS[s.color] ?? '#ccc'} strokeWidth="2" strokeDasharray={s.style === 'dashed' ? '4 3' : undefined} />
              </svg>
              {s.label}
            </span>
          ))}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" onPointerDown={seek} onPointerMove={seek}>
        {ticks(yMax / 1.08).map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="grid" />
            <text x={PAD.l - 5} y={y(v) + 3} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {ticks(tMax).map((v) => (
          <text key={`x${v}`} x={x(v)} y={H - PAD.b + 13} textAnchor="middle">
            {v}
          </text>
        ))}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 3} textAnchor="middle" className="axis">
          {graph.x_label} ({graph.x_unit})
        </text>
        <text x={10} y={(PAD.t + H - PAD.b) / 2} textAnchor="middle" className="axis" transform={`rotate(-90 10 ${(PAD.t + H - PAD.b) / 2})`}>
          {graph.y_label} ({graph.y_unit})
        </text>
        {graph.guides.map((g) => {
          const q = quantities.get(g.quantity_id)
          return (
            <g key={g.quantity_id} className="guide">
              <line x1={PAD.l} x2={W - PAD.r} y1={y(g.y)} y2={y(g.y)} />
              <text x={PAD.l + 6} y={y(g.y) - 4} textAnchor="start">
                {g.label}
                {q && q.value !== null ? ` ${Number(q.value.toPrecision(3))} ${q.unit}` : ''}
              </text>
            </g>
          )
        })}
        {graph.series.map((s) => (
          <polyline
            key={s.id}
            points={s.t.map((t, i) => `${x(t).toFixed(1)},${y(s.y[i]).toFixed(1)}`).join(' ')}
            fill="none"
            stroke={SERIES_COLORS[s.color] ?? '#ccc'}
            strokeWidth={s.style === 'dashed' ? 1.5 : 2.2}
            strokeDasharray={s.style === 'dashed' ? '5 4' : undefined}
            opacity={s.style === 'dashed' ? 0.75 : 1}
          />
        ))}
        <line x1={x(tt)} x2={x(tt)} y1={PAD.t} y2={H - PAD.b} className="cursor" />
        {graph.series.map((s) =>
          // a series ends where its body stops (a ball landing): no dot after that
          tt <= s.t[s.t.length - 1] + 1e-9 ? <circle key={s.id} cx={x(tt)} cy={y(valueAt(s.t, s.y, tt))} r={3.2} fill={SERIES_COLORS[s.color] ?? '#ccc'} /> : null,
        )}
      </svg>
    </figure>
  )
}
