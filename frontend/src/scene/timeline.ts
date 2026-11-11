// Reading the physics timeline at any time: the simulation clock is independent of the frame rate.
// Positions: cubic Hermite (uses the velocities, exact for constant acceleration).
// Orientations: SLERP. Never interpolates across a segment boundary (an event).

import type { BodySample, Quat4, Sample, TimelineModel, Vec3 } from './SceneGraph'

export interface TimelineState {
  t: number
  regime: string
  segment: number
  bodies: Record<string, BodySample>
  forces: Record<string, Vec3> // forces that vary with time, interpolated linearly
}

const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]]
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
const lerp3 = (a: Vec3, b: Vec3, u: number): Vec3 => add(scale(a, 1 - u), b, u)

export function slerp(a: Quat4, b: Quat4, u: number): Quat4 {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  let q = b
  if (d < 0) {
    q = [-b[0], -b[1], -b[2], -b[3]]
    d = -d
  }
  let r: Quat4
  if (d > 0.9995) {
    r = [a[0] + u * (q[0] - a[0]), a[1] + u * (q[1] - a[1]), a[2] + u * (q[2] - a[2]), a[3] + u * (q[3] - a[3])]
  } else {
    const th = Math.acos(d)
    const s0 = Math.sin((1 - u) * th) / Math.sin(th)
    const s1 = Math.sin(u * th) / Math.sin(th)
    r = [s0 * a[0] + s1 * q[0], s0 * a[1] + s1 * q[1], s0 * a[2] + s1 * q[2], s0 * a[3] + s1 * q[3]]
  }
  const n = Math.hypot(...r)
  return [r[0] / n, r[1] / n, r[2] / n, r[3] / n]
}

function interpolate(a: Sample, b: Sample, t: number): Record<string, BodySample> {
  const dt = b.t - a.t
  const u = (t - a.t) / dt
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1
  const h10 = u ** 3 - 2 * u ** 2 + u
  const h01 = -2 * u ** 3 + 3 * u ** 2
  const h11 = u ** 3 - u ** 2
  const out: Record<string, BodySample> = {}
  for (const k of Object.keys(a.bodies)) {
    const sa = a.bodies[k]
    const sb = b.bodies[k]
    let p = scale(sa.p, h00)
    p = add(p, sa.v, h10 * dt)
    p = add(p, sb.p, h01)
    p = add(p, sb.v, h11 * dt)
    out[k] = { p, v: lerp3(sa.v, sb.v, u), a: lerp3(sa.a, sb.a, u), q: slerp(sa.q, sb.q, u), w: lerp3(sa.w, sb.w, u) }
  }
  return out
}

function interpolateForces(a: Sample, b: Sample, u: number): Record<string, Vec3> {
  const out: Record<string, Vec3> = {}
  const fa = a.forces ?? {}
  const fb = b.forces ?? {}
  for (const k of Object.keys(fa)) out[k] = lerp3(fa[k], fb[k] ?? fa[k], u)
  return out
}

/** The segment holding time t: [t0, t1), the last one closed at its end. */
export function segmentIndex(tl: TimelineModel, t: number): number {
  const segs = tl.segments
  for (let i = 0; i < segs.length; i++) {
    if (t >= segs[i].t0 && t < segs[i].t1) return i
  }
  return t < segs[0].t0 ? 0 : segs.length - 1
}

export function stateAt(tl: TimelineModel, time: number): TimelineState {
  const t = Math.min(Math.max(time, 0), tl.t_end)
  const si = segmentIndex(tl, t)
  const seg = tl.segments[si]
  const s = seg.samples
  const tt = Math.min(Math.max(t, seg.t0), seg.t1)
  if (s.length === 1) return { t: tt, regime: seg.regime, segment: si, bodies: s[0].bodies, forces: s[0].forces ?? {} }
  // binary search for the samples around tt
  let lo = 0
  let hi = s.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (s[mid].t <= tt) lo = mid
    else hi = mid
  }
  const a = s[lo]
  const b = s[hi]
  if (b.t === a.t) return { t: tt, regime: seg.regime, segment: si, bodies: a.bodies, forces: a.forces ?? {} }
  return { t: tt, regime: seg.regime, segment: si, bodies: interpolate(a, b, tt), forces: interpolateForces(a, b, (tt - a.t) / (b.t - a.t)) }
}
