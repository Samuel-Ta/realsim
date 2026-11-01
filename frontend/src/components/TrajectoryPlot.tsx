import { useEffect, useMemo, useRef, useState } from 'react'
import type { SimulateResponse, Trial } from '../types'

// Draws the predicted path in metres with equal x/y scale, so the parabola's
// shape is true to life. All positions come from the backend's samples; the
// frontend only interpolates between them, it never evaluates physics.

const M = { left: 52, right: 20, top: 20, bottom: 40 }
const BALL_R = 7
const CAMERA_FPS = 30

interface Props {
  sim: SimulateResponse
  // Measured trials from video: ball-centre positions (m) and the fit to them.
  // Drawn next to the prediction; neither side ever adjusts the other.
  trials?: Trial[]
}

function niceStep(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(raw))
  const f = raw / p
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p
}

// Linear interpolation of the sampled path at time t.
function positionAt(sim: SimulateResponse, t: number): [number, number] {
  const ts = sim.t
  if (t <= 0) return [sim.x[0], sim.y[0]]
  const last = ts.length - 1
  if (t >= ts[last]) return [sim.x[last], sim.y[last]]
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (ts[mid] <= t) lo = mid
    else hi = mid
  }
  const a = (t - ts[lo]) / (ts[hi] - ts[lo])
  return [sim.x[lo] + a * (sim.x[hi] - sim.x[lo]), sim.y[lo] + a * (sim.y[hi] - sim.y[lo])]
}

const fmt = (v: number, d = 3) => Number(v.toPrecision(d)).toString()

export default function TrajectoryPlot({ sim, trials = [] }: Props) {
  const h = sim.y[0] // the path starts at the table edge, so this is the simulated height
  const R = sim.range_m

  // Size the SVG to its container (1 unit = 1 CSS px) so text stays readable on phones.
  const figRef = useRef<HTMLElement>(null)
  const [VB_W, setWidth] = useState(720)
  useEffect(() => {
    const el = figRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(300, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const VB_H = Math.round(Math.min(460, Math.max(280, VB_W * 0.62)))

  // Per trial: tracked points (flagged if used in the fit) and the fitted curve.
  const measured = useMemo(
    () =>
      trials.map((t) => {
        const used = new Set(t.m.fit?.frames_used ?? [])
        const pts: { x: number; y: number; used: boolean }[] = []
        t.m.x_m.forEach((x, i) => {
          const y = t.m.y_m[i]
          if (x !== null && y !== null) pts.push({ x, y, used: used.has(i) })
        })
        const curve = t.m.fit ? t.m.fit.curve_x.map((x, i) => [x, t.m.fit!.curve_y[i]] as [number, number]) : null
        return { key: t.videoId, pts, curve }
      }),
    [trials],
  )
  const measuredPts = useMemo(() => measured.flatMap((t) => t.pts.map((p) => [p.x, p.y] as [number, number])), [measured])
  const hasFit = measured.some((t) => t.curve)

  const view = useMemo(() => {
    const PLOT_W = VB_W - M.left - M.right
    const PLOT_H = VB_H - M.top - M.bottom
    // Widen the view to include measured points (on the table, or beyond the predicted landing).
    const mxMin = Math.min(0, ...measuredPts.map(([x]) => x))
    const mxMax = Math.max(0, ...measuredPts.map(([x]) => x))
    const myMax = Math.max(0, ...measuredPts.map(([, y]) => y))
    const span = Math.max(h, R, mxMax, 0.1)
    const tableW = Math.max(0.35 * span, -mxMin + 0.05 * span)
    const xMin = -tableW - 0.08 * span
    const yMin = 0
    const xNeed = Math.max(R, mxMax) + 0.15 * span - xMin
    const yNeed = Math.max(h, myMax) * 1.12
    const s = Math.min(PLOT_W / xNeed, PLOT_H / yNeed) // px per metre, same on both axes
    const xMax = xMin + PLOT_W / s
    const yMax = yMin + PLOT_H / s
    const px = (x: number) => M.left + (x - xMin) * s
    const py = (y: number) => M.top + PLOT_H - (y - yMin) * s
    const step = niceStep((yMax - yMin) / 5)
    const xTicks: number[] = []
    for (let v = Math.ceil(xMin / step) * step; v <= xMax + 1e-9; v += step) xTicks.push(v)
    const yTicks: number[] = []
    for (let v = 0; v <= yMax + 1e-9; v += step) yTicks.push(v)
    return { px, py, tableW, xTicks, yTicks, step }
  }, [h, R, VB_W, VB_H, measuredPts])

  const { px, py, tableW, xTicks, yTicks, step } = view
  const decimals = Math.max(0, -Math.floor(Math.log10(step)))

  const pathPoints = sim.x.map((x, i) => `${px(x).toFixed(1)},${py(sim.y[i]).toFixed(1)}`).join(' ')

  const strobe = useMemo(() => {
    const pts: [number, number][] = []
    const tf = sim.time_of_flight_s
    for (let k = 1; k / CAMERA_FPS < tf; k++) pts.push(positionAt(sim, k / CAMERA_FPS))
    return pts
  }, [sim])

  // Real-time (or slowed) replay of the predicted motion. The replay is tied to
  // the sim it started on, so a new prediction simply stops showing it.
  const [anim, setAnim] = useState<{ sim: SimulateResponse; t: number } | null>(null)
  const raf = useRef<number | null>(null)
  const play = (speed: number) => {
    if (raf.current !== null) cancelAnimationFrame(raf.current)
    const start = performance.now()
    const tick = (now: number) => {
      const t = ((now - start) / 1000) * speed
      if (t >= sim.time_of_flight_s) {
        setAnim(null)
        raf.current = null
        return
      }
      setAnim({ sim, t })
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }
  useEffect(() => () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current)
  }, [])

  const [bx, by] = anim?.sim === sim ? positionAt(sim, anim.t) : [0, h]
  const legInset = 0.08 * tableW
  const floorY = py(0)
  const edgeX = px(0)
  const topY = py(h)

  return (
    <figure className="plot" ref={figRef}>
      <svg viewBox={`0 0 ${VB_W} ${VB_H}`} role="img" aria-label={`Predicted path: lands ${fmt(R)} m from the table`}>
        {/* grid */}
        <g className="grid">
          {xTicks.map((v) => (
            <line key={`gx${v}`} x1={px(v)} x2={px(v)} y1={M.top} y2={floorY} />
          ))}
          {yTicks.map((v) => (
            <line key={`gy${v}`} x1={M.left} x2={VB_W - M.right} y1={py(v)} y2={py(v)} />
          ))}
        </g>
        <g className="ticks">
          {xTicks
            .filter((v) => v >= -1e-9)
            .map((v) => (
              <text key={`tx${v}`} x={px(v)} y={floorY + 18} textAnchor="middle">
                {Math.abs(v).toFixed(decimals)}
              </text>
            ))}
          {yTicks.map((v) => (
            <text key={`ty${v}`} x={M.left - 8} y={py(v) + 4} textAnchor="end">
              {v.toFixed(decimals)}
            </text>
          ))}
          <text x={VB_W - M.right} y={floorY + 34} textAnchor="end">
            x (m) from table edge
          </text>
          <text x={M.left - 8} y={M.top - 6} textAnchor="end">
            y (m)
          </text>
        </g>

        {/* table */}
        <g className="table">
          <rect x={px(-tableW)} y={topY} width={edgeX - px(-tableW)} height={8} rx={1.5} />
          <rect x={px(-tableW + legInset)} y={topY + 8} width={6} height={floorY - topY - 8} />
          <rect x={px(-legInset) - 6} y={topY + 8} width={6} height={floorY - topY - 8} />
        </g>
        <line className="floor" x1={M.left} x2={VB_W - M.right} y1={floorY} y2={floorY} />

        {/* height dimension */}
        <g className="dim">
          <line x1={edgeX} x2={edgeX} y1={topY} y2={floorY} />
          <text x={(px(-tableW) + edgeX) / 2} y={(topY + floorY) / 2} textAnchor="middle">
            h = {fmt(h)} m
          </text>
        </g>

        {/* prediction */}
        <polyline className="path" points={pathPoints} />
        <g className="strobe">
          {strobe.map(([x, y], i) => (
            <circle key={i} cx={px(x)} cy={py(y)} r={3.2} />
          ))}
        </g>

        {measured.map((t) => (
          <g key={t.key} className="measured">
            {t.curve && (
              <polyline className="fit" points={t.curve.map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join(' ')} />
            )}
            {t.pts.map((p, i) => (
              <circle key={i} className={p.used ? 'used' : 'unused'} cx={px(p.x)} cy={py(p.y)} r={p.used ? 3.4 : 2.6} />
            ))}
          </g>
        ))}

        {/* range dimension + landing point */}
        {R > 0 && (
          <g className="dim">
            <line x1={edgeX} x2={px(R)} y1={floorY - 12} y2={floorY - 12} />
            <text x={(edgeX + px(R)) / 2} y={floorY - 18} textAnchor="middle">
              R = {fmt(R)} m
            </text>
          </g>
        )}
        <path className="landing" d={`M ${px(R) - 6} ${floorY + 1} l 6 -9 l 6 9 z`} />

        <circle className="ball" cx={px(bx)} cy={py(by)} r={BALL_R} />
      </svg>
      <figcaption>
        <span className="legend">
          <span className="legend-item">
            <span className="swatch path-swatch" /> predicted path
          </span>
          <span className="legend-item">
            <span className="swatch strobe-swatch" /> predicted position every 1/{CAMERA_FPS} s
          </span>
          {measuredPts.length > 0 && (
            <span className="legend-item">
              <span className="swatch measured-swatch" /> measured ball centre (hollow: not used in the fit)
            </span>
          )}
          {hasFit && (
            <span className="legend-item">
              <span className="swatch fit-swatch" /> fit to the measured flight
            </span>
          )}
        </span>
        <span className="play">
          <button type="button" onClick={() => play(1)}>
            ▶ Real time
          </button>
          <button type="button" onClick={() => play(0.25)}>
            ▶ ¼ speed
          </button>
        </span>
      </figcaption>
    </figure>
  )
}
