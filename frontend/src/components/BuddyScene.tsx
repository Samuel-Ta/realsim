import { useEffect, useState } from 'react'
import { snapshotStep, type Layers } from '../buddyLayers'
import { withSigma } from '../format'
import type { Motion } from '../motion'
import type { FlightFit, SimulateResponse, Trial } from '../types'

// Buddy's own animation: the student's ball, in its real colour, flying over a
// clean diagram of the experiment, and a description written from the numbers.
// Everything is drawn from the fit (measured) or the simulation (predicted), in
// metres at equal x/y scale; the script only says which layers to show.

const fmt = (v: number, d = 2) => (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d)

interface SceneProps {
  trial: Trial
  motion: Motion
  tau: number
  layers: Layers
  sim: SimulateResponse | null
}

export function SceneStage({ trial, motion, tau, layers, sim }: SceneProps) {
  const fit = trial.m.fit!
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const [W, setW] = useState(900)
  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])

  const r = fit.ball_radius_m
  const h0 = fit.launch_height.value
  const hTable = fit.table_height_m.value
  const hPred = sim?.y[0] ?? hTable
  const reach = Math.max(fit.landing_x.value, sim?.range_m ?? 0)
  const L = Math.max(reach, h0, hPred)
  const vLand = motion.vel(motion.tLand - 1e-6)
  const vScale = (0.33 * Math.max(h0, hTable)) / Math.max(Math.hypot(vLand[0], vLand[1]), 0.3) // metres of arrow per m/s
  const xMin = -0.42 * L
  const xMax = reach + 0.3 * L
  const yMax = Math.max(h0, hPred) + 0.16 * L
  const yMin = -0.13 * L // room for the floor's scale

  // Equal scale, fitted to the width and to about 58% of the screen's height.
  const Hmax = Math.max(240, Math.round(window.innerHeight * 0.58))
  const s = Math.min(W / (xMax - xMin), Hmax / (yMax - yMin))
  const H = Math.round((yMax - yMin) * s)
  const offX = (W - (xMax - xMin) * s) / 2
  const px = (x: number) => offX + (x - xMin) * s
  const py = (y: number) => H - (y - yMin) * s
  const rBall = Math.max(r * s, 9)

  const inFlight = tau >= 0 && tau <= motion.tLand
  const [bx, by] = motion.pos(tau)
  const [vx, vy] = motion.vel(tau)
  const dt = snapshotStep(motion.tLand)
  const snaps: number[] = []
  for (let k = 1; k * dt < motion.tLand - 1e-9 && k * dt <= tau; k++) snaps.push(k * dt)

  const videoT = fit.t_launch + tau
  const dots = trial.m.t
    .map((tt, i) => ({ tt, x: trial.m.x_m[i], y: trial.m.y_m[i], used: fit.frames_used.includes(i) }))
    .filter((p) => p.used && p.x !== null && p.y !== null && p.tt <= videoT)

  // The ball rests on something: the table, or (if it left from higher up) a launcher on it.
  const support = h0 - r - hTable > 0.005
  const ghostPts = sim ? sim.x.map((x, i) => `${px(x).toFixed(1)},${py(sim.y[i]).toFixed(1)}`).join(' ') : ''
  const ghostAt = sim ? ghostPos(sim, tau) : null

  const arrow = (x1: number, y1: number, x2: number, y2: number, cls: string, label: string, side: 'ahead' | 'left' | 'below') => {
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < 5) return null
    const ux = (x2 - x1) / len
    const uy = (y2 - y1) / len
    const head = Math.min(13, len * 0.45)
    const hx = x2 - ux * head
    const hy = y2 - uy * head
    const lx = side === 'ahead' ? x2 + 8 : side === 'left' ? x2 - 10 : x2
    const ly = side === 'ahead' ? y2 + 5 : side === 'left' ? (y1 + y2) / 2 + 5 : y2 + 19
    return (
      <g className={`t-arrow ${cls}`}>
        <line x1={x1} y1={y1} x2={hx} y2={hy} strokeWidth={4} />
        <polygon points={`${x2},${y2} ${hx - uy * head * 0.55},${hy + ux * head * 0.55} ${hx + uy * head * 0.55},${hy - ux * head * 0.55}`} />
        {label && (
          <text x={lx} y={ly} fontSize={15} textAnchor={side === 'left' ? 'end' : side === 'below' ? 'middle' : 'start'}>
            {label}
          </text>
        )}
      </g>
    )
  }

  // Floor ticks every 10 cm (or 5 cm on a small scene).
  const tick = reach > 0.6 ? 0.1 : 0.05
  const ticks: number[] = []
  for (let x = 0; x <= xMax - 0.02; x += tick) ticks.push(Number(x.toFixed(3)))

  return (
    <div className="scene" ref={setEl}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Animation of your throw, drawn from your measurement">
        {/* floor with a scale in metres */}
        <rect className="s-ground" x={0} y={py(0)} width={W} height={H - py(0)} />
        <line className="s-floor" x1={0} x2={W} y1={py(0)} y2={py(0)} />
        {ticks.map((x) => (
          <g key={x} className="s-tick">
            <line x1={px(x)} x2={px(x)} y1={py(0)} y2={py(0) + (Math.round(x / tick) % 2 ? 5 : 9)} />
            {Math.round(x / tick) % 2 === 0 && (
              <text x={px(x)} y={py(0) + 22} textAnchor="middle">
                {x === 0 ? '0' : `${fmt(x, 1)} m`}
              </text>
            )}
          </g>
        ))}

        {/* table, with its height */}
        <rect className="s-table" x={px(xMin) - 4} y={py(hTable)} width={px(0) - px(xMin) + 4} height={7} rx={2} />
        <rect className="s-table" x={px(-0.05 * L) - 4} y={py(hTable) + 7} width={8} height={Math.max(0, py(0) - py(hTable) - 7)} />
        {support && <rect className="s-launcher" x={px(-0.12 * L)} y={py(h0 - r)} width={px(0) - px(-0.12 * L)} height={py(hTable) - py(h0 - r)} rx={2} />}
        <g className="s-dim">
          <line x1={px(xMin) + 18} x2={px(xMin) + 18} y1={py(hTable)} y2={py(0)} />
          <text x={px(xMin) + 26} y={(py(hTable) + py(0)) / 2}>
            {fmt(hTable)} m
          </text>
        </g>

        {/* the prediction */}
        {layers.ghost && sim && (
          <g className="s-ghost">
            <polyline points={ghostPts} strokeDasharray="9 7" />
            {ghostAt && <circle cx={px(ghostAt[0])} cy={py(ghostAt[1])} r={rBall} />}
            <text x={px(sim.range_m)} y={py(0) - 10} textAnchor="middle">
              predicted {fmt(sim.range_m)} m
            </text>
          </g>
        )}

        {/* snapshots at equal times, with their spacing marked when the velocity is shown */}
        {snaps.map((ts) => {
          const [x, y] = motion.pos(ts)
          return (
            <g key={ts}>
              <circle className="s-snap" cx={px(x)} cy={py(y)} r={rBall} fill={trial.m.ball_rgb} />
              {layers.velocity && (
                <>
                  <line className="s-mark-x" x1={px(x)} x2={px(x)} y1={py(0) - 7} y2={py(0) + 7} />
                  <line className="s-mark-y" x1={px(0) - 7} x2={px(0) + 7} y1={py(y)} y2={py(y)} />
                </>
              )}
            </g>
          )
        })}
        {layers.velocity && <line className="s-edge" x1={px(0)} x2={px(0)} y1={py(h0)} y2={py(0)} />}

        {/* where RealSim found the ball */}
        {dots.map((p, i) => (
          <circle key={i} className="s-dot" cx={px(p.x!)} cy={py(p.y!)} r={2.4} />
        ))}

        {/* the ball itself */}
        <g>
          <circle cx={px(bx)} cy={py(by)} r={rBall} fill={trial.m.ball_rgb} className="s-ball" />
          <ellipse className="s-shine" cx={px(bx) - rBall * 0.35} cy={py(by) - rBall * 0.35} rx={rBall * 0.32} ry={rBall * 0.2} />
        </g>
        {!inFlight && tau > motion.tLand && (
          <text className="s-label" x={px(fit.landing_x.value)} y={py(0) + 40} textAnchor="middle">
            landed {fmt(fit.landing_x.value)} m
          </text>
        )}

        {layers.gravity &&
          inFlight &&
          arrow(px(bx) - rBall - 36, py(by), px(bx) - rBall - 36, py(by) + 0.2 * Math.max(h0, hTable) * s, 'a-gravity', `gravity ${fmt(fit.g.value, 1)} m/s²`, 'left')}
        {layers.velocity && inFlight && (
          <>
            {arrow(px(bx), py(by), px(bx + vx * vScale), py(by + vy * vScale), 'a-v', '', 'ahead')}
            {arrow(px(bx), py(by), px(bx + vx * vScale), py(by), 'a-vx', `${fmt(vx)} m/s`, 'ahead')}
            {arrow(px(bx), py(by), px(bx), py(by + vy * vScale), 'a-vy', `${fmt(Math.abs(vy))} m/s`, 'below')}
          </>
        )}
      </svg>
    </div>
  )
}

// The prediction at a time, from the backend's simulated samples (no physics here).
function ghostPos(sim: SimulateResponse, t: number): [number, number] {
  const last = sim.t.length - 1
  if (t <= 0) return [sim.impact.vx_m_s * t, sim.y[0]]
  if (t >= sim.t[last]) return [sim.x[last], sim.y[last]]
  let i = 1
  while (sim.t[i] < t) i++
  const a = (t - sim.t[i - 1]) / (sim.t[i] - sim.t[i - 1])
  return [sim.x[i - 1] + a * (sim.x[i] - sim.x[i - 1]), sim.y[i - 1] + a * (sim.y[i] - sim.y[i - 1])]
}

// "What's happening": the moment on screen, in words and in the equations, with the measured numbers.
export function SceneNotes({ fit, motion, tau, layers, sim }: { fit: FlightFit; motion: Motion; tau: number; layers: Layers; sim: SimulateResponse | null }) {
  const inFlight = tau >= 0 && tau <= motion.tLand
  const t = Math.min(Math.max(tau, 0), motion.tLand)
  const [x, y] = motion.pos(t)
  const [vx, vy] = motion.vel(t)
  const g = fit.g.value
  const vy0 = fit.launch_vy.value
  const h0 = fit.launch_height.value
  const withVy0 = Math.abs(vy0) >= 0.01
  const dt = snapshotStep(motion.tLand)

  return (
    <aside className="scene-notes" aria-label="What's happening">
      <h3>What's happening</h3>
      <p className="n-time">
        {tau < 0 ? 'Rolling towards the edge.' : inFlight ? `${fmt(t, 3)} s after leaving the edge.` : `Landed after ${fmt(motion.tLand, 3)} s.`}
      </p>
      <p className="n-vx">
        <b>Sideways:</b> nothing pushes the ball, so it keeps <b>{fmt(fit.v0.value)} m/s</b> the whole way.
        {inFlight && (
          <span className="n-eq">
            x = vₓ·t = {fmt(vx)} × {fmt(t, 3)} = {fmt(x, 3)} m
          </span>
        )}
      </p>
      <p className="n-vy">
        <b>Down:</b> gravity adds <b>{fmt(g)} m/s</b> of downward speed every second{inFlight ? `: now ${fmt(Math.abs(vy))} m/s.` : '.'}
        {inFlight && (
          <span className="n-eq">
            {withVy0
              ? `y = h₀ + v_y0·t − ½·g·t² = ${fmt(h0, 3)} ${vy0 < 0 ? '−' : '+'} ${fmt(Math.abs(vy0))}×${fmt(t, 3)} − ½×${fmt(g)}×${fmt(t, 3)}² = ${fmt(y, 3)} m`
              : `y = h₀ − ½·g·t² = ${fmt(h0, 3)} − ½ × ${fmt(g)} × ${fmt(t, 3)}² = ${fmt(y, 3)} m`}
          </span>
        )}
      </p>
      {layers.velocity && (
        <p className="n-snap">
          The faint balls are snapshots every {dt} s. Their <span className="c-vx">blue marks</span> are evenly spaced (steady sideways
          speed); their <span className="c-vy">pink marks</span> spread further apart (falling faster and faster).
        </p>
      )}
      {layers.gravity && (
        <p className="n-g">
          <b>Gravity:</b> measured {withSigma(g, fit.g.sigma)} m/s², straight down. The textbook model treats it as the only force in
          flight, ignoring air resistance.
        </p>
      )}
      {layers.ghost && sim && (
        <p className="n-ghost">
          <b>Dashed:</b> the prediction from your problem lands at {fmt(sim.range_m)} m. Your ball landed at{' '}
          {withSigma(fit.landing_x.value, fit.landing_x.sigma)} m.
        </p>
      )}
      <p className="n-key small">
        <span className="k-ball" /> your ball, from the measurement · <span className="k-dot" /> where RealSim found it
      </p>
    </aside>
  )
}
