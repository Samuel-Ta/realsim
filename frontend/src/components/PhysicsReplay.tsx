import { useEffect, useRef, useState } from 'react'
import type { FlightFit, SimulateResponse, Trial } from '../types'
import './PhysicsReplay.css'

// "Show me the physics": a cartoon of the student's own ball replaying its
// measured flight, with gravity and the two parts of its velocity drawn on it,
// next to a ghost ball following the prediction. Every position, arrow and
// caption comes from the fit and the simulation; nothing here is invented.

interface Props {
  trials: Trial[]
  sim: SimulateResponse | null
}

const M = { left: 16, right: 16, top: 16, bottom: 28 }
const G_ARROW = 0.2 // metres: the gravity arrow's fixed length
const SPEEDS = [0.25, 0.5, 1]

interface Motion {
  pos: (tau: number) => [number, number]
  vel: (tau: number) => [number, number]
  tLand: number
}

// The measured flight, from the fit: x = v0 t, y = h0 + vy0 t - g t^2 / 2.
function measuredMotion(f: FlightFit): Motion {
  const v0 = f.v0.value
  const g = f.g.value
  const vy0 = f.launch_vy.value
  const h0 = f.launch_height.value
  const tLand = f.landing_x.value / v0
  return {
    tLand,
    pos: (t) =>
      t < 0
        ? [v0 * t, h0]
        : t <= tLand
          ? [v0 * t, h0 + vy0 * t - 0.5 * g * t * t]
          : [f.landing_x.value, f.ball_radius_m],
    vel: (t) => (t < 0 ? [v0, 0] : t <= tLand ? [v0, vy0 - g * t] : [0, 0]),
  }
}

// The prediction: interpolate the backend's simulated samples (no physics here).
function predictedMotion(sim: SimulateResponse): Pick<Motion, 'pos' | 'tLand'> {
  const vx = sim.impact.vx_m_s
  const last = sim.t.length - 1
  const at = (t: number, arr: number[]) => {
    if (t <= 0) return arr[0]
    if (t >= sim.t[last]) return arr[last]
    let i = 1
    while (sim.t[i] < t) i++
    const a = (t - sim.t[i - 1]) / (sim.t[i] - sim.t[i - 1])
    return arr[i - 1] + a * (arr[i] - arr[i - 1])
  }
  return {
    tLand: sim.time_of_flight_s,
    pos: (t) => (t < 0 ? [vx * t, sim.y[0]] : [at(t, sim.x), at(t, sim.y)]),
  }
}

const fmt = (v: number, d = 2) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(d)

export default function PhysicsReplay({ trials, sim }: Props) {
  const fitted = trials.filter((t) => t.m.fit)
  const [chosen, setChosen] = useState<string | null>(null)
  const trial = fitted.find((t) => t.videoId === chosen) ?? fitted.at(-1) ?? null
  const fit = trial?.m.fit ?? null

  const [show, setShow] = useState({ parts: true, gravity: true, ghost: true, dots: true })
  const [speed, setSpeed] = useState(0.25)
  const [tau, setTau] = useState<number | null>(null) // null: at rest before the start
  const [playing, setPlaying] = useState(false)
  const raf = useRef<number | null>(null)

  const real = fit ? measuredMotion(fit) : null
  const ghost = sim ? predictedMotion(sim) : null
  const tStart = -0.25
  const tEnd = Math.max(real?.tLand ?? 0, ghost?.tLand ?? 0) + 0.35
  const t = tau ?? tStart

  // Size the drawing to its container so text stays readable on phones. A
  // callback ref, because the drawing only appears once a trial is tracked.
  const [figEl, setFigEl] = useState<HTMLDivElement | null>(null)
  const [W, setW] = useState(720)
  useEffect(() => {
    if (!figEl) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(figEl)
    return () => ro.disconnect()
  }, [figEl])

  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current)
    },
    [],
  )

  if (!fit || !real || !trial) {
    return (
      <section className="card replay-card">
        <h2>See the physics</h2>
        <p className="muted small">Track a throw in step 2 to replay it here as a cartoon, with its forces and velocity drawn on.</p>
      </section>
    )
  }

  const play = () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current)
    const from = tau === null || tau >= tEnd ? tStart : tau
    const startWall = performance.now()
    setPlaying(true)
    const tick = (now: number) => {
      const next = from + ((now - startWall) / 1000) * speed
      if (next >= tEnd) {
        setTau(tEnd)
        setPlaying(false)
        raf.current = null
        return
      }
      setTau(next)
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }
  const pause = () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current)
    raf.current = null
    setPlaying(false)
  }

  // View: equal x/y scale, covering the table, both flights and the arrows.
  const h0 = fit.launch_height.value
  const hTable = sim?.y[0] ?? fit.table_height_m.value
  const xMin = -0.45
  const xMax = Math.max(fit.landing_x.value, sim?.range_m ?? 0) + 0.3
  const yMax = Math.max(h0, hTable) + 0.3
  // Velocity arrows to scale, the fastest (at landing) about a third of the scene's height.
  const vLand = real.vel(real.tLand - 1e-6)
  const vScale = (0.33 * yMax) / Math.max(Math.hypot(vLand[0], vLand[1]), 0.5) // metres of arrow per m/s
  const yMin = Math.min(0, vLand[1] * vScale) - 0.04 // room below the floor for the arrows at landing
  // Height follows the scene's own proportions, so phones get a full-width drawing.
  const sWide = (W - M.left - M.right) / (xMax - xMin)
  const H = Math.round(Math.min(520, Math.max(220, (yMax - yMin) * sWide + M.top + M.bottom)))
  const s = Math.min(sWide, (H - M.top - M.bottom) / (yMax - yMin))
  const px = (x: number) => M.left + (x - xMin) * s
  const py = (y: number) => H - M.bottom - (y - yMin) * s
  const rBall = Math.max(fit.ball_radius_m * s, 12)

  const [bx, by] = real.pos(t)
  const [vx, vy] = real.vel(t)
  const inFlight = t >= 0 && t <= real.tLand
  const [gx, gy] = ghost ? ghost.pos(t) : [0, 0]
  const g = fit.g.value
  const videoT = fit.t_launch + t
  const trail = trial.m.t
    .map((tt, i) => ({ tt, x: trial.m.x_m[i], y: trial.m.y_m[i], used: fit.frames_used.includes(i) }))
    .filter((p) => p.x !== null && p.y !== null && p.tt <= videoT)

  const caption =
    t < 0
      ? `On the table the ball rolls at ${fmt(fit.v0.value)} m/s (measured). Watch what happens at the edge.`
      : inFlight
        ? `Sideways: nothing pushes the ball, so vₓ stays ${fmt(vx)} m/s. Downwards: gravity adds ${fmt(g, 1)} m/s of speed every second, so after ${fmt(t)} s the ball is falling at ${fmt(Math.abs(vy))} m/s.`
        : `Landed ${fmt(fit.landing_x.value)} m from the table after ${fmt(real.tLand)} s.` +
          (sim ? ` The ghost (the prediction) lands at ${fmt(sim.range_m)} m.` : '')

  return (
    <section className="card replay-card">
      <div className="replay-head">
        <h2>See the physics</h2>
        {fitted.length > 1 && (
          <label className="small">
            Trial{' '}
            <select value={trial.videoId} onChange={(e) => setChosen(e.target.value)}>
              {fitted.map((tr) => (
                <option key={tr.videoId} value={tr.videoId}>
                  {tr.n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="replay" ref={setFigEl}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cartoon replay of the measured throw with forces and velocity">
          {/* table and floor */}
          <rect className="r-table" x={px(xMin)} y={py(hTable)} width={px(0) - px(xMin)} height={8} rx={2} />
          <rect className="r-table" x={px(-0.06)} y={py(hTable) + 8} width={7} height={py(0) - py(hTable) - 8} />
          <rect className="r-ground" x={0} y={py(0)} width={W} height={H - py(0)} />
          <line className="r-floor" x1={0} x2={W} y1={py(0)} y2={py(0)} />

          {/* tracked positions so far */}
          {show.dots &&
            trail.map((p, i) => (
              <circle key={i} className={p.used ? 'r-dot used' : 'r-dot'} cx={px(p.x!)} cy={py(p.y!)} r={2.6} />
            ))}

          {/* prediction ghost */}
          {show.ghost && ghost && (
            <g className="r-ghost">
              <circle cx={px(gx)} cy={py(gy)} r={rBall} />
            </g>
          )}

          {/* the ball, cartoon style, in its real colour */}
          <g className="r-ball">
            {inFlight && <SpeedLines x={px(bx)} y={py(by)} vx={vx} vy={vy} r={rBall} />}
            <circle cx={px(bx)} cy={py(by)} r={rBall} fill={trial.m.ball_rgb} />
            <ellipse className="shine" cx={px(bx) - rBall * 0.35} cy={py(by) - rBall * 0.35} rx={rBall * 0.32} ry={rBall * 0.2} />
          </g>

          {/* arrows */}
          {/* only in flight: on the table, the table's push balances gravity */}
          {show.gravity && inFlight && (
            <Arrow
              className="a-gravity"
              x1={px(bx) - rBall - 10}
              y1={py(by)}
              x2={px(bx) - rBall - 10}
              y2={py(by) + G_ARROW * s}
              label={`gravity, g = ${fmt(g, 2)} m/s²`}
              side="left"
            />
          )}
          {show.parts && t <= real.tLand && (
            <>
              <Arrow className="a-vx" x1={px(bx)} y1={py(by)} x2={px(bx + vx * vScale)} y2={py(by)} label={`vₓ ${fmt(vx)} m/s`} side="ahead" />
              {Math.abs(vy) > 0.02 && (
                <Arrow className="a-vy" x1={px(bx)} y1={py(by)} x2={px(bx)} y2={py(by + vy * vScale)} label={`v_y ${fmt(vy)} m/s`} side="right" />
              )}
              {Math.abs(vy) > 0.02 && (
                <Arrow className="a-v" x1={px(bx)} y1={py(by)} x2={px(bx + vx * vScale)} y2={py(by + vy * vScale)} label="" side="right" />
              )}
            </>
          )}
        </svg>
      </div>

      <p className="replay-legend small">
        <span>
          <span className="lg-ball" style={{ background: trial.m.ball_rgb }} /> your ball (measured)
        </span>
        {show.ghost && ghost && (
          <span>
            <span className="lg-ghost" /> prediction
          </span>
        )}
        {show.dots && (
          <span>
            <span className="lg-dot" /> tracked positions
          </span>
        )}
      </p>
      <p className="replay-caption">{caption}</p>
      <dl className="replay-readout small">
        <div>
          <dt>time after the edge</dt>
          <dd>{t < 0 ? '–' : `${fmt(Math.min(t, real.tLand))} s`}</dd>
        </div>
        <div>
          <dt>vₓ (sideways)</dt>
          <dd className="c-vx">{fmt(vx)} m/s</dd>
        </div>
        <div>
          <dt>v_y (up/down)</dt>
          <dd className="c-vy">{fmt(vy)} m/s</dd>
        </div>
        <div>
          <dt>speed</dt>
          <dd>{fmt(Math.hypot(vx, vy))} m/s</dd>
        </div>
      </dl>

      <div className="replay-controls">
        <button type="button" className="primary" onClick={playing ? pause : play}>
          {playing ? '⏸ Pause' : t >= tEnd ? '↺ Replay' : '▶ Play'}
        </button>
        <span className="speeds">
          {SPEEDS.map((v) => (
            <button key={v} type="button" className={v === speed ? 'on' : undefined} onClick={() => setSpeed(v)}>
              {v === 1 ? 'real time' : `${v === 0.25 ? '¼' : '½'}×`}
            </button>
          ))}
        </span>
        <input
          type="range"
          aria-label="Time"
          min={tStart}
          max={tEnd}
          step={0.005}
          value={t}
          onChange={(e) => {
            pause()
            setTau(Number(e.target.value))
          }}
        />
      </div>
      <div className="replay-toggles small">
        {(
          [
            ['parts', 'velocity and its parts'],
            ['gravity', 'gravity'],
            ['ghost', 'prediction ghost'],
            ['dots', 'tracked positions'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            <input type="checkbox" checked={show[key]} onChange={(e) => setShow((v) => ({ ...v, [key]: e.target.checked }))} />{' '}
            {label}
          </label>
        ))}
      </div>
      <p className="small muted">
        The ball follows your measured flight (the fit to the tracked positions); the ghost follows the prediction, which
        treats the ball as a point at the table-top height. Velocity arrows are to scale: {fmt(vScale * 100, 0)} cm of drawing per
        m/s (the gravity arrow only shows direction).
      </p>
    </section>
  )
}

function Arrow({
  x1,
  y1,
  x2,
  y2,
  label,
  className,
  side,
}: {
  x1: number
  y1: number
  x2: number
  y2: number
  label: string
  className: string
  side: 'ahead' | 'left' | 'right'
}) {
  const len = Math.hypot(x2 - x1, y2 - y1)
  if (len < 4) return null
  const ux = (x2 - x1) / len
  const uy = (y2 - y1) / len
  const head = Math.min(11, len * 0.45)
  const hx = x2 - ux * head
  const hy = y2 - uy * head
  const points = `${x2},${y2} ${hx - uy * head * 0.5},${hy + ux * head * 0.5} ${hx + uy * head * 0.5},${hy - ux * head * 0.5}`
  const lx = side === 'ahead' ? x2 + 6 : side === 'left' ? x2 - 8 : x2 + 8
  const ly = side === 'ahead' ? y2 + 4 : (y1 + y2) / 2 + (side === 'left' ? 12 : 0)
  return (
    <g className={`arrow ${className}`}>
      <line x1={x1} y1={y1} x2={hx} y2={hy} />
      <polygon points={points} />
      {label && (
        <text x={lx} y={ly} textAnchor={side === 'left' ? 'end' : 'start'}>
          {label}
        </text>
      )}
    </g>
  )
}

// Short streaks behind a moving ball, pointing back along its velocity.
function SpeedLines({ x, y, vx, vy, r }: { x: number; y: number; vx: number; vy: number; r: number }) {
  const v = Math.hypot(vx, vy)
  if (v < 0.1) return null
  // Screen direction of travel (screen y points down).
  const ux = vx / v
  const uy = -vy / v
  const len = Math.min(26, 6 + v * 5)
  return (
    <g className="speed-lines">
      {[-0.55, 0, 0.55].map((o) => {
        const sx = x - ux * (r + 3) - uy * o * r
        const sy = y - uy * (r + 3) + ux * o * r
        return <line key={o} x1={sx} y1={sy} x2={sx - ux * len} y2={sy - uy * len} />
      })}
    </g>
  )
}
