import { describe, expect, it } from 'vitest'
import type { SceneGraph } from './SceneGraph'
import { segmentIndex, slerp, stateAt } from './timeline'
import reverses from './__fixtures__/incline_reverses.json'

const scene = reverses as unknown as SceneGraph
const tl = scene.timeline!

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

describe('timeline sampling', () => {
  it('gives the same state at the same time whatever the frame rate', () => {
    const shared = []
    for (let t = 0; t < tl.t_end; t += 1 / 30) shared.push(Number(t.toFixed(9)))
    const at = (fps: number) => {
      const m = new Map<number, number[]>()
      for (let k = 0; k * (1 / fps) < tl.t_end; k++) {
        const t = Number((k / fps).toFixed(9))
        m.set(t, stateAt(tl, t).bodies.body.p)
      }
      return m
    }
    const s30 = at(30)
    const s60 = at(60)
    const s120 = at(120)
    for (const t of shared) {
      expect(dist(s60.get(t)!, s30.get(t)!)).toBe(0)
      expect(dist(s120.get(t)!, s30.get(t)!)).toBe(0)
    }
  })

  it('is exact for constant acceleration between samples', () => {
    const seg = tl.segments[0]
    const s0 = seg.samples[0].bodies.body
    for (const t of [0.0013, 0.1, 0.33, 0.5]) {
      const p = stateAt(tl, t).bodies.body.p
      const expected = s0.p.map((x, i) => x + s0.v[i] * t + 0.5 * s0.a[i] * t * t)
      expect(dist(p, expected)).toBeLessThan(1e-9)
    }
  })

  it('never interpolates across an event', () => {
    const ev = tl.events[0]
    expect(ev.type).toBe('reverses')
    const before = stateAt(tl, ev.time - 1e-9)
    const at = stateAt(tl, ev.time)
    expect(before.segment).toBe(0)
    expect(at.segment).toBe(1)
    expect(dist(at.bodies.body.p, ev.post.bodies.body.p)).toBeLessThan(1e-9) // the exact event position
    expect(segmentIndex(tl, tl.t_end)).toBe(tl.segments.length - 1)
  })

  it('clamps outside the timeline', () => {
    expect(stateAt(tl, -1).t).toBe(0)
    expect(stateAt(tl, 1e9).t).toBe(tl.t_end)
  })
})

describe('slerp', () => {
  it('stays normalised and takes the short way round', () => {
    const a: [number, number, number, number] = [1, 0, 0, 0]
    const b: [number, number, number, number] = [Math.cos(Math.PI / 4), 0, 0, Math.sin(Math.PI / 4)]
    const m = slerp(a, b, 0.5)
    expect(Math.hypot(...m)).toBeCloseTo(1, 12)
    const neg = slerp(a, [-b[0], -b[1], -b[2], -b[3]], 0.5)
    for (let i = 0; i < 4; i++) expect(neg[i]).toBeCloseTo(m[i], 12)
  })
})
