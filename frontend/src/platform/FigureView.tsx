// Draws a Figure from a 2D engine as SVG. It maps the engine's coordinates to the screen and plays the
// engine's animation frames; it computes no physics. Colours follow each primitive's role.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ComponentPrim, Figure, FigureGraph, P2, Primitive, Role } from './figure'

const W = 900
const H = 540
const PAD = 26

const ROLE_COLOR: Record<Role, string> = {
  object: '#51d8ff',
  image: '#ffb547',
  ray: '#ffe08a',
  virtual: '#8a97aa',
  axis: '#5b6a80',
  surface: '#c9d4e0',
  force: '#6fe3a1',
  field: '#51d8ff',
  equipotential: '#9277ff',
  current: '#ffd23f',
  wire: '#c9d4e0',
  component: '#f4f7fb',
  particle: '#ff8a3d',
  trajectory: '#51d8ff',
  wave: '#51d8ff',
  envelope: '#9277ff',
  guide: '#66748a',
  body: '#8fa3b8',
  label: '#9ba9ba',
}
const DASH = { solid: undefined, dashed: '7 5', dotted: '2 5' } as const

interface Mapper {
  x: (v: number) => number
  y: (v: number) => number
  s: number // px per unit (x), for radii given in figure units
}

function mapper(fig: Figure): Mapper {
  const [[x0, y0], [x1, y1]] = fig.axes.bounds
  const dx = x1 - x0 || 1
  const dy = y1 - y0 || 1
  let sx = (W - 2 * PAD) / dx
  let sy = (H - 2 * PAD) / dy
  if (fig.axes.equal) sx = sy = Math.min(sx, sy)
  const ox = (W - sx * dx) / 2
  const oy = (H - sy * dy) / 2
  return { x: (v) => ox + (v - x0) * sx, y: (v) => H - oy - (v - y0) * sy, s: sx }
}

const path = (pts: P2[], m: Mapper) => pts.map(([x, y]) => `${m.x(x).toFixed(1)},${m.y(y).toFixed(1)}`).join(' ')

/** The frame at animation time t: linear interpolation between the two nearest frames. */
function frameAt(anim: NonNullable<Figure['animation']>, u: number): Record<string, P2[]> {
  const n = anim.frames.length
  const f = u * (anim.loop ? n : n - 1)
  const i = Math.floor(f) % n
  const j = anim.loop ? (i + 1) % n : Math.min(i + 1, n - 1)
  const w = f - Math.floor(f)
  const a = anim.frames[i]
  const b = anim.frames[j]
  const out: Record<string, P2[]> = {}
  for (const id of Object.keys(a)) {
    const pa = a[id]
    const pb = b[id] ?? pa
    // dots that travel round a loop and wrap (charge flow) step from frame to frame; everything else glides
    out[id] = id.startsWith('flow_') ? pa : pa.map(([x, y], k) => [x + ((pb[k]?.[0] ?? x) - x) * w, y + ((pb[k]?.[1] ?? y) - y) * w] as P2)
  }
  return out
}

function CircuitPart({ c, m }: { c: ComponentPrim; m: Mapper }) {
  const ax = m.x(c.a[0])
  const ay = m.y(c.a[1])
  const bx = m.x(c.b[0])
  const by = m.y(c.b[1])
  const len = Math.hypot(bx - ax, by - ay) || 1
  const ux = (bx - ax) / len
  const uy = (by - ay) / len
  const nx = -uy
  const ny = ux
  const mx = (ax + bx) / 2
  const my = (ay + by) / 2
  const horizontal = Math.abs(ux) > Math.abs(uy)
  const lx = horizontal ? mx : mx - 26
  const ly = horizontal ? my - 22 : my
  const label = (
    <text x={lx} y={ly} textAnchor={horizontal ? 'middle' : 'end'} className="fig-part-label">
      <tspan className="pl">{c.label}</tspan>
      <tspan dx="6" className="pv">
        {c.value}
      </tspan>
    </text>
  )
  if (c.type === 'cell') {
    // two plates across the wire: the long thin one is +, at end b
    const gap = 6
    const p = (k: number, half: number) => `${mx + ux * k + nx * half},${my + uy * k + ny * half} ${mx + ux * k - nx * half},${my + uy * k - ny * half}`
    return (
      <g className="fig-part">
        <line x1={ax} y1={ay} x2={mx - ux * gap} y2={my - uy * gap} />
        <line x1={mx + ux * gap} y1={my + uy * gap} x2={bx} y2={by} />
        <polyline points={p(-gap, 9)} strokeWidth={5} />
        <polyline points={p(gap, 18)} strokeWidth={2} />
        <text x={mx + ux * gap + nx * 30} y={my + uy * gap + ny * 30 + 4} textAnchor="middle" className="fig-sign">
          +
        </text>
        {label}
      </g>
    )
  }
  // a resistor: a box on the wire
  const half = Math.min(len * 0.32, 34)
  const w = 9
  const corners = [
    [mx - ux * half + nx * w, my - uy * half + ny * w],
    [mx + ux * half + nx * w, my + uy * half + ny * w],
    [mx + ux * half - nx * w, my + uy * half - ny * w],
    [mx - ux * half - nx * w, my - uy * half - ny * w],
  ]
  return (
    <g className="fig-part">
      <line x1={ax} y1={ay} x2={mx - ux * half} y2={my - uy * half} />
      <line x1={mx + ux * half} y1={my + uy * half} x2={bx} y2={by} />
      <polygon points={corners.map((p) => p.join(',')).join(' ')} />
      {label}
    </g>
  )
}

function Prim({ p, m, moved }: { p: Primitive; m: Mapper; moved?: P2[] }) {
  const color = p.kind === 'component' ? ROLE_COLOR.component : ROLE_COLOR[p.role]
  switch (p.kind) {
    case 'line': {
      const pts = moved ?? p.points
      return <polyline points={path(pts, m)} fill="none" stroke={color} strokeWidth={p.width} strokeDasharray={DASH[p.style]} strokeLinejoin="round" strokeLinecap="round" markerEnd={p.arrow ? `url(#arrow-${p.role})` : undefined} opacity={p.role === 'field' ? 0.75 : 1} />
    }
    case 'circle': {
      const c = moved?.[0] ?? p.center
      const r = p.px ? p.r : Math.max(p.r * m.s, 1.5)
      const sign = p.label === '+' || p.label === '−'
      const fill = sign ? (p.label === '+' ? '#ff6b6b' : '#6ba8ff') : color
      return (
        <g>
          <circle cx={m.x(c[0])} cy={m.y(c[1])} r={r} fill={p.fill ? fill : 'none'} stroke={fill} strokeWidth={p.fill ? 0 : 1.5} fillOpacity={p.role === 'body' ? 0.55 : 0.95} />
          {sign && (
            <text x={m.x(c[0])} y={m.y(c[1]) + 5} textAnchor="middle" className="fig-sign on-charge">
              {p.label}
            </text>
          )}
        </g>
      )
    }
    case 'polygon':
      return <polygon points={path(p.points, m)} fill={p.fill ? color : 'none'} fillOpacity={0.15} stroke={color} />
    case 'text':
      return (
        <text x={m.x(p.at[0])} y={m.y(p.at[1]) + 4} textAnchor={p.anchor} className={`fig-text role-${p.role}`}>
          {p.text}
        </text>
      )
    case 'component':
      return <CircuitPart c={p} m={m} />
  }
}

export function FigureView({ figure, playing = true }: { figure: Figure; playing?: boolean }) {
  const m = useMemo(() => mapper(figure), [figure])
  const anim = figure.animation
  const [u, setU] = useState(0)
  const start = useRef<number | null>(null)
  // real time when the motion lasts a few seconds; otherwise scaled to a watchable loop
  const span = anim ? anim.t[anim.t.length - 1] - anim.t[0] || 1 : 1
  const duration = anim ? (anim.time_unit === 's' && span >= 1.5 && span <= 12 ? span : 6) : 1
  useEffect(() => {
    if (!anim || !playing) return
    let raf = 0
    start.current = null
    const tick = (now: number) => {
      if (start.current === null) start.current = now
      const e = (now - start.current) / 1000 / duration
      setU(anim.loop ? e % 1 : Math.min(e, 1))
      if (anim.loop || e < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [anim, playing, duration])
  const frame = useMemo(() => (anim ? frameAt(anim, u) : {}), [anim, u])
  const ids = new Set(figure.layers.map((p) => p.id).filter(Boolean))
  const roles = [...new Set(figure.layers.flatMap((p) => (p.kind === 'line' && p.arrow ? [p.role] : [])))]
  const [[x0, y0], [x1, y1]] = figure.axes.bounds
  const zeroX = x0 <= 0 && x1 >= 0
  const zeroY = y0 <= 0 && y1 >= 0
  return (
    <svg className="figure" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${figure.title}. ${figure.caption}`}>
      <defs>
        {roles.map((r) => (
          <marker key={r} id={`arrow-${r}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,1 L9,5 L0,9 z" fill={ROLE_COLOR[r]} />
          </marker>
        ))}
      </defs>
      {figure.axes.grid && (
        <g className="fig-grid">
          {Array.from({ length: 11 }, (_, i) => (
            <line key={`v${i}`} x1={m.x(x0 + ((x1 - x0) * i) / 10)} x2={m.x(x0 + ((x1 - x0) * i) / 10)} y1={m.y(y0)} y2={m.y(y1)} />
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <line key={`h${i}`} y1={m.y(y0 + ((y1 - y0) * i) / 6)} y2={m.y(y0 + ((y1 - y0) * i) / 6)} x1={m.x(x0)} x2={m.x(x1)} />
          ))}
        </g>
      )}
      {figure.axes.show_axes && (
        <g className="fig-axes">
          {zeroY && <line x1={m.x(x0)} x2={m.x(x1)} y1={m.y(0)} y2={m.y(0)} />}
          {zeroX && <line x1={m.x(0)} x2={m.x(0)} y1={m.y(y0)} y2={m.y(y1)} />}
          <text x={W - PAD} y={H - 6} textAnchor="end">
            {[figure.axes.x_label, figure.axes.x_unit && `(${figure.axes.x_unit})`].filter(Boolean).join(' ')} {fmtSpan(x1 - x0)} wide
          </text>
        </g>
      )}
      <clipPath id="fig-clip">
        <rect x={4} y={4} width={W - 8} height={H - 8} rx={12} />
      </clipPath>
      <g clipPath="url(#fig-clip)">
        {figure.layers.map((p, i) => (
          <Prim key={p.id || i} p={p} m={m} moved={p.id ? frame[p.id] : undefined} />
        ))}
      </g>
      {/* frame entries that aren't primitives: free dots (charges flowing through a circuit) */}
      {Object.entries(frame)
        .filter(([id]) => !ids.has(id))
        .flatMap(([id, pts]) => pts.map((pt, k) => <circle key={`${id}-${k}`} cx={m.x(pt[0])} cy={m.y(pt[1])} r={3.5} fill={ROLE_COLOR.current} />))}
    </svg>
  )
}

function fmtSpan(v: number) {
  const a = Math.abs(v)
  if (a < 1e-12) return '0'
  if (a >= 1e4 || a < 1e-2) return v.toExponential(1)
  return String(Number(v.toPrecision(3)))
}

/** A small x–y graph from an engine (lines, dashed lines or bars). */
export function GraphView({ graph }: { graph: FigureGraph }) {
  const w = 420
  const h = 200
  const pad = { l: 44, r: 10, t: 10, b: 30 }
  const all = graph.series.flatMap((s) => s.points)
  if (!all.length) return null
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(0, ...ys)
  const y1 = Math.max(...ys) * 1.05 || 1
  const X = (v: number) => pad.l + ((v - x0) / (x1 - x0 || 1)) * (w - pad.l - pad.r)
  const Y = (v: number) => h - pad.b - ((v - y0) / (y1 - y0 || 1)) * (h - pad.t - pad.b)
  const colors = ['#51d8ff', '#ffb547', '#9277ff']
  return (
    <figure className="fig-graph">
      <figcaption>
        <b>{graph.title}</b>
        {graph.series.map((s, i) => (
          <span key={s.label} style={{ color: colors[i % 3] }}>
            {s.style === 'dashed' ? '┄' : s.style === 'bars' ? '▮' : '─'} {s.label}
          </span>
        ))}
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`}>
        <line x1={pad.l} x2={w - pad.r} y1={Y(0)} y2={Y(0)} className="g-axis" />
        <line x1={pad.l} x2={pad.l} y1={pad.t} y2={h - pad.b} className="g-axis" />
        {(y0 < 0 ? [y0, 0, Math.max(...ys)] : [0, Math.max(...ys) / 2, Math.max(...ys)]).map((v) => (
          <text key={v} x={pad.l - 5} y={Y(v) + 3} textAnchor="end">
            {fmtSpan(v)}
          </text>
        ))}
        {[x0, (x0 + x1) / 2, x1].map((v) => (
          <text key={v} x={X(v)} y={h - pad.b + 13} textAnchor="middle">
            {fmtSpan(v)}
          </text>
        ))}
        <text x={(pad.l + w - pad.r) / 2} y={h - 3} textAnchor="middle">
          {graph.x_label}
        </text>
        {graph.series.map((s, i) =>
          s.style === 'bars' ? (
            <g key={s.label}>
              {s.points.map(([x, y], k) => {
                const bw = ((w - pad.l - pad.r) / s.points.length) * 0.8
                return <rect key={k} x={X(x) - bw / 2} y={Y(y)} width={bw} height={Math.max(0, Y(0) - Y(y))} fill={colors[i % 3]} opacity={0.45} />
              })}
            </g>
          ) : (
            <polyline key={s.label} points={s.points.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(' ')} fill="none" stroke={colors[i % 3]} strokeWidth={1.8} strokeDasharray={s.style === 'dashed' ? '5 4' : undefined} />
          ),
        )}
      </svg>
    </figure>
  )
}
