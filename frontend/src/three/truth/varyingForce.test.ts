import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { SceneGraph } from '../../scene/SceneGraph'
import falling from '../../scene/__fixtures__/falling_default.json'
import { stateAt } from '../../scene/timeline'
import { deepFreeze, forceLabel, forceNow, forceTransform } from './visualTruth'

const scene = deepFreeze(structuredClone(falling) as unknown as SceneGraph)
const tl = scene.timeline!
const drag = scene.physical.forces.find((f) => f.id === 'D_light_air')!
const display = scene.visual.forces.find((d) => d.force_id === 'D_light_air')!

describe('forces that vary with time (air drag)', () => {
  it('reads the vector from the timeline, interpolated between samples', () => {
    const seg = tl.segments[0].samples
    const a = seg[10]
    const b = seg[11]
    const mid = stateAt(tl, (a.t + b.t) / 2).forces.D_light_air
    expect(mid[1]).toBeCloseTo((a.forces.D_light_air[1] + b.forces.D_light_air[1]) / 2, 9)
    expect(stateAt(tl, 0).forces.D_light_air[1]).toBeCloseTo(0, 12) // at rest: no drag
  })

  it('draws it on the same single scale, never longer than the recorded largest value', () => {
    const t = 0.5
    const now = forceNow(drag, stateAt(tl, t).forces.D_light_air)
    expect(now).not.toBe(drag)
    expect(now.magnitude).toBeLessThan(drag.magnitude)
    const tr = forceTransform(new THREE.Vector3(), now, display, 1, drag)
    expect(tr.length).toBeCloseTo((display.length * now.magnitude) / drag.magnitude, 12)
    expect(tr.direction.y).toBeCloseTo(1, 12) // drag points up while falling
    expect(forceLabel(now)).not.toBe(forceLabel(drag)) // the label shows this moment's value
  })

  it('leaves forces that do not vary untouched', () => {
    const W = scene.physical.forces.find((f) => f.id === 'W_light_air')!
    expect(forceNow(W, [0, 5, 0])).toBe(W)
  })

  it('carries every body through the timeline, and no ball goes below the ground', () => {
    const ids = scene.physical.objects.filter((o) => o.dynamic).map((o) => o.id)
    expect(ids).toHaveLength(4)
    for (let i = 0; i <= 400; i++) {
      const st = stateAt(tl, (tl.t_end * i) / 400)
      for (const id of ids) expect(st.bodies[id].p[1] - 0.11).toBeGreaterThan(-1e-9)
    }
  })
})
