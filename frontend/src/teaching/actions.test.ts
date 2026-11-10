import { describe, expect, it } from 'vitest'
import type { SceneGraph } from '../scene/SceneGraph'
import holds from '../scene/__fixtures__/incline_holds.json'
import reverses from '../scene/__fixtures__/incline_reverses.json'
import { LessonError, validateLesson } from './actions'

const moving = reverses as unknown as SceneGraph
const still = holds as unknown as SceneGraph

describe('lesson validation (mirrors the backend)', () => {
  it("accepts the backend's own lessons", () => {
    expect(validateLesson(moving.educational.lesson, moving).length).toBeGreaterThan(5)
    expect(validateLesson(still.educational.lesson, still).length).toBeGreaterThan(5)
  })

  it('rejects anything that could change the physics or point at nothing', () => {
    const bad: Record<string, unknown>[] = [
      { id: 'x', type: 'grow_force', target: 'W', params: { value: 100 } },
      { id: 'x', type: 'set_force', target: 'W' },
      { id: 'x', type: 'grow_force', target: 'W', magnitude: 5 },
      { id: 'x', type: 'focus', target: 'body', position: [0, 0, 0] },
      { id: 'x', type: 'grow_force', target: 'made_up' },
      { id: 'x', type: 'decompose', target: 'W', params: { frame: 'nowhere' } },
      { id: 'x', type: 'say', say: 'hi', clock: 'event', on_event: 'no_such_event' },
      { id: 'x', type: 'play_motion', params: { speed: 50 } },
    ]
    for (const b of bad) expect(() => validateLesson([b], moving)).toThrow(LessonError)
  })

  it('accepts event-clock actions on real events, and rejects motion on a static scene', () => {
    expect(() => validateLesson([{ id: 'e', type: 'say', say: 'there', clock: 'event', on_event: 'reverses' }], moving)).not.toThrow()
    const staticScene = { ...still, timeline: null }
    expect(() => validateLesson([{ id: 'p', type: 'play_motion' }], staticScene)).toThrow(LessonError)
  })
})
