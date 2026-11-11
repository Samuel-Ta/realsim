// The visual truth contract: visual transformations can never communicate a wrong physical value.
//
// - Physical records (forces, timelines, results) are frozen: the renderer can't write to them.
// - A force's direction comes only from its physical vector; its drawn length only from the scene's
//   single arrow scale; its label only from its recorded magnitude.
// - Appearance (glow, ribbon width, particles, animation) lives in ForceAppearance, joined by id, and
//   is decorative: it never encodes a magnitude unless ENCODINGS says so, with its source.

import * as THREE from 'three'
import type { ForceDisplay, ForceRecord, SceneGraph, TimelineModel } from '../../scene/SceneGraph'
import { stateAt } from '../../scene/timeline'

/** Freeze a scene graph in place so no renderer or teaching code can modify physical truth. */
export function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v)
  }
  return o
}

const UP = new THREE.Vector3(0, 1, 0)

/**
 * A force at this moment. A force that varies with time (drag) takes its vector from the timeline
 * sample; its record keeps the largest value. Returns a new record: the frozen one is never touched.
 */
export function forceNow(force: ForceRecord, sampled: [number, number, number] | undefined): ForceRecord {
  if (!force.varies || !sampled) return force
  return { ...force, vector: sampled, magnitude: Math.hypot(...sampled) }
}

/**
 * Where and how to draw a force: direction from physics, length from the visual layer. For a
 * varying force, the drawn length scales with |F(t)| on the scene's same single arrow scale (the
 * display length belongs to the recorded, largest magnitude).
 */
export function forceTransform(origin: THREE.Vector3, force: ForceRecord, display: ForceDisplay, grow = 1, recorded?: ForceRecord) {
  const direction = new THREE.Vector3(...force.vector).normalize()
  const ratio = recorded && recorded.magnitude > 0 ? Math.min(force.magnitude / recorded.magnitude, 1) : 1
  return {
    position: origin.clone(),
    direction,
    quaternion: new THREE.Quaternion().setFromUnitVectors(UP, direction),
    length: display.length * ratio * Math.min(Math.max(grow, 0), 1),
    capped: display.capped && ratio > 0.999,
  }
}

/** The label text: the recorded magnitude (or range), never something worked out from the drawing. */
export function forceLabel(force: ForceRecord): string {
  const fmt = (v: number) => {
    const a = Math.abs(v)
    return (a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2)).replace('-', '−')
  }
  if (force.status !== 'unique' && force.range) {
    const [lo, hi] = force.range
    return `${force.symbol} = ${lo === null ? '−∞' : fmt(lo)} to ${hi === null ? '∞' : fmt(hi)} N`
  }
  if (force.status !== 'unique') return `${force.symbol} = not determined`
  return `${force.symbol} = ${fmt(force.magnitude)} N`
}

export interface ForceAppearance {
  forceId: string
  coreColor: string
  glowIntensity: number // decorative emphasis
  envelopeWidth: number // decorative, never proportional to the force
  particleDensity: number // decorative unless an encoding says otherwise
  animationStyle: string
}

export type SourceType = 'physical_result' | 'input' | 'visual_parameter'
export type Mapping = 'direction' | 'magnitude' | 'position' | 'categorical' | 'decorative'

export interface VisualEncoding {
  element: string
  sourceType: SourceType
  source: string // where the value comes from
  mapping: Mapping
  note: string
}

/** Every visual element and what it means. Shown to students as the "What am I seeing?" key. */
export const ENCODINGS: VisualEncoding[] = [
  { element: 'Arrow direction', sourceType: 'physical_result', source: 'force vector', mapping: 'direction', note: 'exactly the direction the solver found' },
  { element: 'Arrow length', sourceType: 'visual_parameter', source: 'one scale per scene (N per metre drawn)', mapping: 'magnitude', note: 'longer means bigger; clamped, with a break mark when capped' },
  { element: 'Arrow label', sourceType: 'physical_result', source: 'force magnitude', mapping: 'magnitude', note: 'the true value, in newtons' },
  { element: 'Arrow colour', sourceType: 'visual_parameter', source: 'force kind', mapping: 'categorical', note: 'green gravity, amber normal, red friction…' },
  { element: 'Glow, ribbon width, flowing pulses', sourceType: 'visual_parameter', source: 'emphasis', mapping: 'decorative', note: 'brightness says “look here”, not “stronger”' },
  { element: 'Body position and rotation', sourceType: 'physical_result', source: 'simulation timeline', mapping: 'position', note: 'read by time, identical at any frame rate' },
  { element: 'Velocity trail', sourceType: 'physical_result', source: 'simulation timeline', mapping: 'position', note: 'where the body was over the last moment' },
  { element: 'Acceleration wake', sourceType: 'physical_result', source: 'timeline acceleration', mapping: 'magnitude', note: 'a visual gain on the real acceleration; no unit' },
  { element: 'Friction particles', sourceType: 'physical_result', source: 'rate of work done by kinetic friction (μk·N·|v_slip|)', mapping: 'magnitude', note: 'a visual encoding of energy dissipated, not a temperature' },
  { element: 'Contact glow', sourceType: 'physical_result', source: 'contact regime and friction', mapping: 'categorical', note: 'contact activity: steady when static, streaming when sliding; not a stress map' },
  { element: 'Components and angle', sourceType: 'physical_result', source: 'decomposition results', mapping: 'magnitude', note: 'values come from the solver, not from the drawing' },
  { element: 'Ghost (amber)', sourceType: 'physical_result', source: 'the previous solution', mapping: 'position', note: 'the last run, on the same clock' },
  { element: 'Platform grid, rings, field streams', sourceType: 'visual_parameter', source: 'environment', mapping: 'decorative', note: 'decoration: not a measuring scale' },
  { element: 'Slow motion at events', sourceType: 'visual_parameter', source: 'playback speed', mapping: 'decorative', note: 'only playback slows; the physics is unchanged' },
]

/**
 * Rate of work done by kinetic friction at time t (W), from the timeline's recorded dissipated energy.
 * Used as a visual encoding (particle emission), labelled as such.
 */
export function dissipationRate(tl: TimelineModel | null, t: number): number {
  if (!tl) return 0
  // the recorded dissipated energy, linearly interpolated within the segment holding t
  const energyAt = (time: number) => {
    const st = stateAt(tl, time)
    const smp = tl.segments[st.segment].samples
    let i = 0
    while (i < smp.length - 2 && smp[i + 1].t <= st.t) i++
    const s0 = smp[i]
    const s1 = smp[Math.min(i + 1, smp.length - 1)]
    const e0 = s0.energy.dissipated ?? 0
    const e1 = s1.energy.dissipated ?? 0
    return s1.t > s0.t ? e0 + ((e1 - e0) * (st.t - s0.t)) / (s1.t - s0.t) : e0
  }
  const h = 1 / 480
  const t0 = Math.max(0, t - h)
  const t1 = Math.min(tl.t_end, t + h)
  return t1 > t0 ? Math.max(0, (energyAt(t1) - energyAt(t0)) / (t1 - t0)) : 0
}

/** The sliding speed of the contact point along the slope (m/s), from the timeline. */
export function slipSpeed(scene: SceneGraph, t: number): number {
  const tl = scene.timeline
  if (!tl) return 0
  const st = stateAt(tl, t)
  const b = st.bodies.body
  if (!b) return 0
  const v = Math.hypot(b.v[0], b.v[1], b.v[2])
  const ball = scene.physical.objects.find((o) => o.id === 'body')
  if (ball?.type === 'ball') return Math.abs(v - Math.abs(b.w[2]) * (ball.dimensions.radius ?? 0))
  return v
}
