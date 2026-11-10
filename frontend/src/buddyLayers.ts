// What Buddy has drawn so far; a script's steps switch these on.
export interface Layers {
  velocity: boolean
  gravity: boolean
  ghost: boolean
  panel: { kind: 'row' | 'check'; id: string } | null
}

export const NO_LAYERS: Layers = { velocity: false, gravity: false, ghost: false, panel: null }

const STEPS = [0.005, 0.01, 0.02, 0.025, 0.04, 0.05, 0.1, 0.2, 0.25, 0.5, 1]

// A round time between snapshots of the ball, giving about eight of them in flight.
export function snapshotStep(tLand: number): number {
  return STEPS.find((s) => s >= tLand / 9) ?? 1
}
