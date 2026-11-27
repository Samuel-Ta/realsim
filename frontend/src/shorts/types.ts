import type { FC } from 'react'
import type { CutState } from './cutaway'

export type V3 = [number, number, number]

/** One shot: a line of narration, and the camera's slow move while it is spoken. */
export interface Shot {
  say: string
  cam: [from: V3, to: V3]
  look: V3 | [from: V3, to: V3]
  fov?: number
  /** how deep the sharp zone is, in scene units (small = macro close-up) */
  focus?: number
  /** scene values to aim for from the start of the shot */
  set?: CutState
  /** scene values to aim for part-way through (0 to 1 of the shot) */
  cue?: { at: number; set: CutState }
  /** labels to show during the shot */
  tags?: string[]
  /** frame Dr. Toby, who says this line to camera (the camera move is worked out from where he stands) */
  toby?: boolean
  /** apply `set` at once instead of easing towards it (a new setup in a built film) */
  snap?: boolean
}

export interface ShortDef {
  id: string
  title: string
  /** the live lab this Short leads into: 'engine:<name>' or a 3D lab such as 'incline' */
  lab: string
  tryLabel: string
  initial: CutState
  Scene: FC<{ live: CutState; tags: string[] }>
  shots: Shot[]
  /**
   * The live lab: the same scene, driven by the engine. `map` turns the engine's inputs and results into
   * scene values (sizes are drawn to fit the desk; timing and angles are the engine's). `supports` says
   * whether this scene can show a given setup (otherwise the lab falls back to the engine's own figure).
   */
  live?: {
    view: { cam: V3; look: V3; fov?: number }
    map: (params: Record<string, number | string>, results: Record<string, number | null>) => CutState
    supports?: (params: Record<string, number | string>) => boolean
  }
  /** where Dr. Toby stands on the desk (cm), and the point he looks at while he explains */
  toby: { at: V3; lookAt: V3; h?: number }
}

/** The student's own values, exactly as the engine returned them (inputs and computed results). */
export interface YourNumber {
  id: string
  label: string
  value: number | null
  unit: string
  source: 'input' | 'result'
}
