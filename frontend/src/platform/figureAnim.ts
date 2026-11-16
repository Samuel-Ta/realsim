// Shared by the 2D and 3D figure views: role colours, the animation's frame at a given moment and its
// on-screen timing. Presentation only: interpolation between the engine's own frames, no physics.

import type { Figure, P2, Role } from './figure'

export const ROLE_COLOR: Record<Role, string> = {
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

/** The frame at animation time t: linear interpolation between the two nearest frames. */
export function frameAt(anim: NonNullable<Figure['animation']>, u: number): Record<string, P2[]> {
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

/** Seconds one pass of the animation takes on screen: real time when the motion lasts a few seconds, otherwise a watchable loop. */
export function animDuration(anim: Figure['animation']): number {
  if (!anim) return 1
  const span = anim.t[anim.t.length - 1] - anim.t[0] || 1
  return anim.time_unit === 's' && span >= 1.5 && span <= 12 ? span : 6
}

/** The current animation frame, written by the driver each render frame and read by everything it moves. */
export class FrameStore {
  now: Record<string, P2[]>
  constructor(first: Record<string, P2[]>) {
    this.now = first
  }
  show(frame: Record<string, P2[]>) {
    this.now = frame
  }
}

const BAND = ['#1a1a1a', '#7a4a21', '#d33', '#ff8c1a', '#f5d90a', '#2e9d3c', '#2f6fe0', '#8a3fd1', '#8b8b8b', '#f2f2f2']

/** The resistor colour code for a value like "4 Ω" or "4.7 kΩ" (two digits, multiplier, gold tolerance); null if unreadable. */
export function colourCode(value: string): string[] | null {
  const m = value.replace(',', '.').match(/([\d.]+)\s*([kM]?)\s*Ω/)
  if (!m) return null
  const ohms = parseFloat(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'M' ? 1e6 : 1)
  if (!(ohms > 0)) return null
  let e = Math.floor(Math.log10(ohms)) - 1
  let d = Math.round(ohms / 10 ** e)
  if (d >= 100) {
    d = Math.round(d / 10)
    e += 1
  }
  const mult = e === -1 ? '#c9a640' : e === -2 ? '#c0c0c0' : e >= 0 && e <= 9 ? BAND[e] : null
  if (!mult) return null
  return [BAND[Math.floor(d / 10)], BAND[d % 10], mult, '#c9a640']
}
