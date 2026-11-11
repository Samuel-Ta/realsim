// The educational animation language, mirrored from backend/teaching/actions.py.
// Actions can only reveal, focus, play, freeze or narrate: there is no field that could
// change a force, position or result, and anything unknown rejects the whole lesson.

import type { SceneGraph } from '../scene/SceneGraph'

export const ACTION_TYPES = [
  'show_scene',
  'focus',
  'grow_force',
  'decompose',
  'highlight_contact',
  'tighten_rope',
  'torque_arc',
  'play_motion',
  'freeze',
  'ghost',
  'energy_bars',
  'moment_gradient',
  'show_equation',
  'show_answer',
  'say',
  'clear',
  'buddy_point',
  'buddy_trace',
] as const
export type ActionType = (typeof ACTION_TYPES)[number]
export const CAMERA_VIEWS = ['overview', 'object_focus', 'force_focus', 'contact_focus', 'top_view', 'side_view', 'diagram_view'] as const
export type CameraView = (typeof CAMERA_VIEWS)[number]
export type Clock = 'lesson' | 'simulation' | 'event'
export type Mode = 'physical' | 'diagram' | 'analytical'

export interface ActionParams {
  view?: CameraView
  frame?: string
  speed?: number
  mode?: Mode
}

export interface EducationalAction {
  id: string
  type: ActionType
  target?: string | null
  clock: Clock
  start?: number | null
  on_event?: string | null
  duration: number
  say: string
  params: ActionParams
}

const ACTION_KEYS = new Set(['id', 'type', 'target', 'clock', 'start', 'on_event', 'duration', 'say', 'params'])
const PARAM_KEYS = new Set(['view', 'frame', 'speed', 'mode'])

export class LessonError extends Error {}

function ids(scene: SceneGraph) {
  const tl = scene.timeline
  return {
    objects: new Set(scene.physical.objects.map((o) => o.id)),
    forces: new Set(scene.physical.forces.map((f) => f.id)),
    contacts: new Set(scene.physical.constraints.filter((c) => c.type === 'contact').map((c) => c.id)),
    ropes: new Set(scene.physical.constraints.filter((c) => c.type === 'rope').map((c) => c.id)),
    frames: new Set(scene.frames.map((f) => f.id)),
    steps: new Set(scene.educational.steps.map((s) => s.id)),
    results: new Set([...scene.educational.results, ...scene.educational.inputs].map((q) => q.id)),
    events: new Set(tl ? [...tl.events.map((e) => e.id), ...tl.events.map((e) => e.type)] : []),
    beams: new Set(scene.physical.objects.filter((o) => o.type === 'beam').map((o) => o.id)),
  }
}

export function parseAction(raw: Record<string, unknown>, scene: SceneGraph): EducationalAction {
  for (const k of Object.keys(raw)) if (!ACTION_KEYS.has(k)) throw new LessonError(`unknown field ${k}`)
  const params = (raw.params ?? {}) as Record<string, unknown>
  for (const k of Object.keys(params)) if (!PARAM_KEYS.has(k)) throw new LessonError(`unknown parameter ${k}`)
  const type = raw.type as ActionType
  if (!ACTION_TYPES.includes(type)) throw new LessonError(`unknown action ${String(raw.type)}`)
  const a: EducationalAction = {
    id: String(raw.id),
    type,
    target: (raw.target as string | null | undefined) ?? null,
    clock: (raw.clock as Clock | undefined) ?? 'lesson',
    start: (raw.start as number | null | undefined) ?? null,
    on_event: (raw.on_event as string | null | undefined) ?? null,
    duration: (raw.duration as number | undefined) ?? 1,
    say: (raw.say as string | undefined) ?? '',
    params: params as ActionParams,
  }
  if (a.params.view && !CAMERA_VIEWS.includes(a.params.view)) throw new LessonError(`${a.id}: unknown view ${a.params.view}`)
  if (a.params.speed !== undefined && !(a.params.speed >= 0.1 && a.params.speed <= 4)) throw new LessonError(`${a.id}: speed out of range`)
  if (!(a.duration >= 0 && a.duration <= 30)) throw new LessonError(`${a.id}: duration out of range`)
  if (a.say.length > 400) throw new LessonError(`${a.id}: too much to say`)

  const s = ids(scene)
  const focusable = new Set([...s.objects, ...s.forces, ...s.contacts, ...s.ropes])
  const need: Partial<Record<ActionType, [Set<string>, string]>> = {
    focus: [focusable, 'something in the scene'],
    grow_force: [s.forces, 'a force'],
    decompose: [s.forces, 'a force'],
    highlight_contact: [s.contacts, 'a contact'],
    tighten_rope: [s.ropes, 'a rope'],
    torque_arc: [s.forces, 'a force'],
    moment_gradient: [s.beams, 'a beam'],
    show_equation: [s.steps, 'a worked step'],
    show_answer: [s.results, 'a result'],
    buddy_point: [focusable, 'something in the scene'],
    buddy_trace: [s.forces, 'a force'],
  }
  const req = need[a.type]
  if (req && !req[0].has(a.target ?? '')) throw new LessonError(`${a.id}: ${a.type} needs ${req[1]}`)
  if (!req && a.target && !['say', 'clear', 'show_scene'].includes(a.type) && !focusable.has(a.target)) {
    throw new LessonError(`${a.id}: unknown target ${a.target}`)
  }
  if (a.type === 'decompose' && !s.frames.has(a.params.frame ?? '')) throw new LessonError(`${a.id}: decompose needs a frame`)
  if (['play_motion', 'freeze', 'energy_bars', 'ghost'].includes(a.type) && !scene.timeline) throw new LessonError(`${a.id}: needs motion`)
  if (a.clock === 'event' && !s.events.has(a.on_event ?? '')) throw new LessonError(`${a.id}: no such event`)
  if (a.clock === 'simulation' && a.start === null) throw new LessonError(`${a.id}: needs a start time`)
  if (a.type === 'say' && !a.say.trim()) throw new LessonError(`${a.id}: say needs words`)
  return a
}

export function validateLesson(raw: Record<string, unknown>[], scene: SceneGraph): EducationalAction[] {
  return raw.map((r) => parseAction(r, scene))
}
