// Built films, template "what if you change one thing": one of the labs' own scenes, run by the engine for three setups
// that differ in one thing, shown one after another. The lines and every number are the backend's (builder.py);
// this file only chooses the camera for each shot, from the lab film's own opening framing.

import type { BuiltFilm } from '../api'
import type { CutState } from './cutaway'
import { SHORTS } from './index'
import type { ShortDef, Shot, V3 } from './types'

// labs whose setups change size need a wider frame than their film's opening shot: the lens bench grows with the distances
const FRAME: Record<string, { cam: [V3, V3]; look: V3; fov: number }> = {
  optics: { cam: [[-4, 30, 104], [-5, 28, 96]], look: [-5, 9, 0], fov: 30 },
}

const lerp = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]

export function makeWhatIfFilm(f: BuiltFilm): ShortDef | null {
  const base = SHORTS.find((s) => s.lab === `engine:${f.engine}`)
  if (!base?.live || !f.variants.length) return null
  // each setup as scene values, exactly as the live lab would show it
  const states: CutState[] = f.variants.map((v) => ({ ...base.live!.map(v.params, Object.fromEntries(v.readouts.map((r) => [r.id, r.value]))), liveMode: 1 }))
  const open = FRAME[f.engine] ?? base.shots[0]
  const lk = open.look as V3 | [V3, V3]
  const look: V3 = Array.isArray(lk[0]) ? (lk as [V3, V3])[0] : (lk as V3)
  const [c0, c1] = open.cam
  const dist = Math.hypot(c1[0] - look[0], c1[1] - look[1], c1[2] - look[2])
  const at = (k: number): [V3, V3] => [lerp(c0, look, k), lerp(c1, look, k)]
  const shots: Shot[] = f.shots.map((s) => {
    const fov = open.fov ?? 30
    if (s.kind === 'variant') {
      // alternate between the full view and a step closer, so each new setup reads as a new shot
      const k = s.variant! % 2 === 0 ? 0.04 : 0.16
      return { say: s.say, cam: at(k), look, fov, focus: dist * (1 - k) * 0.7, set: states[s.variant!], snap: true }
    }
    if (s.kind === 'close') return { say: s.say, cam: at(0.32), look, fov, focus: dist * 0.45, set: states[s.variant!], snap: true }
    return { say: s.say, toby: s.toby, cam: [c0, c1], look, fov, focus: 'focus' in open && typeof open.focus === 'number' ? open.focus : dist * 0.7 }
  })
  const q = new URLSearchParams(Object.entries(f.params).map(([k, v]) => [k, String(v)]))
  return { ...base, id: `whatif-${f.engine}`, title: f.title, lab: `engine:${f.engine}?${q}`, initial: { ...base.initial, ...states[0] }, shots }
}
