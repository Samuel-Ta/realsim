import { describe, expect, it } from 'vitest'
import { colourCode, frameAt } from './figureAnim'

const [BLACK, BROWN, RED, ORANGE, YELLOW, , , VIOLET] = ['#1a1a1a', '#7a4a21', '#d33', '#ff8c1a', '#f5d90a', '#2e9d3c', '#2f6fe0', '#8a3fd1']
const GOLD = '#c9a640'

describe('resistor colour code (the bands drawn on 3D resistors must state their real value)', () => {
  it('reads ohms, kilohms and megohms', () => {
    expect(colourCode('4 Ω')).toEqual([YELLOW, BLACK, GOLD, GOLD]) // 40 × 0.1
    expect(colourCode('4.7 kΩ')).toEqual([YELLOW, VIOLET, RED, GOLD]) // 47 × 100
    expect(colourCode('330 Ω')).toEqual([ORANGE, ORANGE, BROWN, GOLD]) // 33 × 10
    expect(colourCode('1 MΩ')).toEqual([BROWN, BLACK, '#2e9d3c', GOLD]) // 10 × 10⁵
  })
  it('draws no code when the value cannot be read', () => {
    expect(colourCode('12 V')).toBeNull()
    expect(colourCode('0 Ω')).toBeNull()
  })
})

describe('animation frames', () => {
  it('interpolates between the engine’s frames and steps flowing charges', () => {
    const anim = { t: [0, 1], frames: [{ a: [[0, 0]] as [number, number][], flow_x: [[0, 0]] as [number, number][] }, { a: [[2, 4]] as [number, number][], flow_x: [[9, 9]] as [number, number][] }], loop: false, time_unit: 's' }
    const f = frameAt(anim, 0.5)
    expect(f.a[0]).toEqual([1, 2])
    expect(f.flow_x[0]).toEqual([0, 0])
  })
})
