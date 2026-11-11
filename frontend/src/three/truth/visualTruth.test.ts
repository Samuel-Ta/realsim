import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { SceneGraph } from '../../scene/SceneGraph'
import reverses from '../../scene/__fixtures__/incline_reverses.json'
import { computeBlend } from '../blend'
import { deepFreeze, dissipationRate, ENCODINGS, forceLabel, forceTransform } from './visualTruth'

const scene = deepFreeze(structuredClone(reverses) as unknown as SceneGraph)

describe('the visual truth contract', () => {
  it('draws every force exactly along its physical vector, at the scene scale', () => {
    for (const f of scene.physical.forces) {
      const d = scene.visual.forces.find((x) => x.force_id === f.id)!
      const t = forceTransform(new THREE.Vector3(1, 2, 3), f, d)
      const v = new THREE.Vector3(...f.vector).normalize()
      expect(t.direction.distanceTo(v)).toBeLessThan(1e-12)
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(t.quaternion).distanceTo(v)).toBeLessThan(1e-9)
      expect(t.length).toBe(d.length)
      expect(forceTransform(new THREE.Vector3(), f, d, 0.5).length).toBeCloseTo(d.length / 2, 12)
    }
  })

  it('labels show the recorded magnitude', () => {
    const w = scene.physical.forces.find((f) => f.id === 'W')!
    expect(forceLabel(w)).toBe(`W = ${w.magnitude.toFixed(1)} N`)
    expect(forceLabel({ ...w, status: 'bounded', range: [-20, 10] })).toBe('W = −20.0 to 10.0 N')
  })

  it('physics records are frozen: the renderer cannot change them', () => {
    const f = scene.physical.forces[0]
    expect(() => {
      ;(f.vector as number[])[0] = 999
    }).toThrow()
    expect(() => {
      ;(f as { magnitude: number }).magnitude = 1
    }).toThrow()
    expect(Object.isFrozen(scene.timeline!.segments[0].samples[0].bodies.body.p)).toBe(true)
  })

  it('every visual element states what it encodes', () => {
    for (const e of ENCODINGS) {
      expect(['physical_result', 'input', 'visual_parameter']).toContain(e.sourceType)
      expect(e.source.length).toBeGreaterThan(3)
    }
    // anything decorative must come from a visual parameter, never pretend to be a result
    for (const e of ENCODINGS.filter((x) => x.mapping === 'decorative')) expect(e.sourceType).toBe('visual_parameter')
  })

  it('friction particles follow the real rate of work by kinetic friction', () => {
    // sliding up a 25° slope, μk 0.2, 5 kg at 4 m/s: rate = μk·N·|v| at the start
    const n = 5 * 9.81 * Math.cos((25 * Math.PI) / 180)
    expect(dissipationRate(scene.timeline, 0.01)).toBeCloseTo(0.2 * n * (4 - 5.9241 * 0.01), 0)
    expect(dissipationRate(null, 1)).toBe(0)
  })
})

describe('the view blend', () => {
  it('runs from full physical to full analytical, smoothly', () => {
    const p = computeBlend(0)
    const d = computeBlend(1)
    const a = computeBlend(2)
    expect(p.physicalMaterial).toBe(1)
    expect(p.forceVisibility).toBe(0)
    expect(p.depthAwareForces).toBe(true)
    expect(d.forceVisibility).toBe(1)
    expect(d.equationVisibility).toBe(0)
    expect(a.equationVisibility).toBe(1)
    expect(a.depthAwareForces).toBe(false)
    let prev = computeBlend(0)
    for (let s = 0.01; s <= 2; s += 0.01) {
      const b = computeBlend(s)
      expect(b.physicalMaterial).toBeLessThanOrEqual(prev.physicalMaterial + 1e-12)
      expect(b.equationVisibility).toBeGreaterThanOrEqual(prev.equationVisibility - 1e-12)
      prev = b
    }
    expect(computeBlend(1, 5).s).toBe(2) // a mode's bias can't push past analytical
  })
})
