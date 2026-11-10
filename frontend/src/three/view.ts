// What the visualization shows right now: set by the student (mode slider) and the lesson
// (reveal, focus, decompose...). Presentation only: nothing here is a physical value.

import * as THREE from 'three'
import type { CameraView } from '../teaching/actions'

export interface ViewState {
  mode: number // 0 physical … 1 diagram … 2 analytical (blends in between)
  revealed: Record<string, number> // force id -> when it was revealed (performance.now), for the grow animation
  allForces: boolean // diagram mode shows every force, not just the revealed ones
  decompose: { force: string; frame: string; start: number } | null
  contact: string | null // highlighted contact
  focus: string | null // the primary object or force (visual hierarchy)
  equations: string[] // worked steps pinned in the scene (analytical)
  answer: string | null // result id being shown
  ghost: boolean
}

export const INITIAL_VIEW: ViewState = {
  mode: 0,
  revealed: {},
  allForces: false,
  decompose: null,
  contact: null,
  focus: null,
  equations: [],
  answer: null,
  ghost: true,
}

export interface CameraCommand {
  view: CameraView
  target: string | null
  duration: number
  nonce: number // a new command each time, even for the same view
}

/** Where every body is at the current simulation time; written once per frame by the timeline driver. */
export interface Poses {
  t: number
  regime: string
  bodies: Map<string, { p: THREE.Vector3; q: THREE.Quaternion }>
}

export function createPoses(): Poses {
  return { t: 0, regime: '', bodies: new Map() }
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
export const ease = (x: number) => {
  const u = clamp01(x)
  return u * u * (3 - 2 * u)
}
