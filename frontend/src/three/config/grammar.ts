// The force and motion grammars, and the spatial UI: how physics is drawn, the same everywhere.

import type { ForceKind } from '../../scene/SceneGraph'

// Arrow geometry as fractions of the scene size. The LENGTH of an arrow always comes from the
// scene graph's visual layer (one scale per scene); these only shape the drawing around it.
export const ARROW = {
  shaft: 0.0075, // the core's radius
  envelope: 2.6, // the luminous envelope's radius, × the core
  headLength: 0.045,
  headRadius: 0.02,
  marker: 0.011,
  breakGap: 0.03, // the gap drawn in a capped arrow
  glow: 2.6, // emissive intensity of a highlighted core: only these pass the bloom threshold
  restGlow: 1.15,
  grow: 650, // ms for a revealed force to grow in
}

export type ForceBehaviour = 'stream' | 'pulse' | 'steady' | 'particles' | 'elastic' | 'wave'

/** How each kind of force moves while it's shown. Decorative: it never changes the vector. */
export const FORCE_BEHAVIOUR: Record<ForceKind, ForceBehaviour> = {
  gravity: 'stream', // a continuous downward stream along the shaft
  normal: 'pulse', // an expanding pulse at the contact
  friction: 'particles', // static: steady; kinetic: a particle stream (chosen per regime)
  tension: 'elastic',
  applied: 'steady',
  reaction: 'wave',
  spring: 'elastic',
}

export const MOTION = {
  trailSeconds: 0.9, // how much recent path the velocity trail shows
  trailWidth: 0.012, // × scene size
  wakeGain: 0.06, // acceleration wake size per m/s² (visual gain)
  ghostFade: 1.6, // s for an event ghost to fade
  momentSlow: 0.25, // playback speed factor at the heart of a physics moment
  momentSpan: 0.18, // s of simulation time on each side of an event that are slowed
}

export const PARTICLES = { high: 420, medium: 160, low: 40 }

export const LABEL = {
  fontPx: 13,
  pad: 6,
  leaderAfterPx: 10,
}

export const DECOMPOSITION = {
  seconds: 2.6,
  // phase windows (fractions of the sequence), from the "Dimensional Reveal"
  phases: {
    awaken: [0, 0.17], // 0.00–0.45 s: axes light up, the slope's frame turns into view
    separate: [0.17, 0.37], // 0.45–0.95 s: the weight is isolated, a projection plane appears
    construct: [0.37, 0.58], // 0.95–1.50 s: projection lines from the tip
    emerge: [0.58, 0.83], // 1.50–2.15 s: components grow; the parallelogram is traced
    resolve: [0.83, 1], // 2.15–2.60 s: values, the angle and the equations
  },
}
