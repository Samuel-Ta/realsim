// Quality profiles, post-processing and camera profiles. The visual identity (palette, materials,
// force grammar, HUD) is the same on every tier; only cost changes.

export type QualityTier = 'high' | 'medium' | 'low'

export interface QualitySettings {
  dpr: [number, number]
  shadowMapSize: number
  softShadows: boolean
  bloom: number // 0 = off (emissive colours are kept)
  segments: number
  materials: 'full' | 'standard' | 'simplified'
  reflections: boolean
  depthOfField: boolean
  chromaticAberration: boolean
  particles: 'full' | 'reduced' | 'minimal'
  trails: 'full' | 'reduced' | 'simplified'
  contact: 'full' | 'simplified' | 'static'
  multisampling: number
  ao: 'full' | 'half' | 'off' // ambient occlusion (N8AO): contact darkening where parts meet
  smaa: boolean // post-process anti-aliasing when hardware multisampling is off
  hdri: boolean // image-based lighting from a real studio photograph (Poly Haven, CC0)
}

export const QUALITY: Record<QualityTier, QualitySettings> = {
  high: {
    dpr: [1, 2], shadowMapSize: 2048, softShadows: true, bloom: 0.62, segments: 48, materials: 'full', reflections: true,
    depthOfField: true, chromaticAberration: true, particles: 'full', trails: 'full', contact: 'full', multisampling: 0, // hardware MSAA doesn't combine with ambient occlusion: SMAA instead
    ao: 'full', smaa: true, hdri: true,
  },
  medium: {
    dpr: [1, 1.5], shadowMapSize: 1024, softShadows: false, bloom: 0.55, segments: 32, materials: 'standard', reflections: true,
    depthOfField: false, chromaticAberration: false, particles: 'reduced', trails: 'reduced', contact: 'simplified', multisampling: 0,
    ao: 'half', smaa: true, hdri: true,
  },
  low: {
    dpr: [1, 1], shadowMapSize: 512, softShadows: false, bloom: 0, segments: 20, materials: 'simplified', reflections: false,
    depthOfField: false, chromaticAberration: false, particles: 'minimal', trails: 'simplified', contact: 'static', multisampling: 0,
    ao: 'off', smaa: true, hdri: false,
  },
}

export const POST = {
  bloomThreshold: 1.8, // only emissive cores (> 1) bloom
  bloomSmoothing: 0.1,
  vignette: { offset: 0.28, darkness: 0.5 },
  dof: { bokehScale: 2.2, focusRange: 0.05 }, // focus range as a fraction of the scene size
  chromatic: { offset: 0.0018, seconds: 0.35 }, // a brief accent at a regime change: a metaphor, not physics
}

export type CameraFraming = 'wide' | 'medium' | 'macro'

/** Presentation cues for simulation events (never new physics). */
export const CAMERA_CUES: Record<string, { framing: CameraFraming; seconds: number; moment: boolean }> = {
  stops: { framing: 'medium', seconds: 0.8, moment: true },
  reverses: { framing: 'medium', seconds: 0.8, moment: true },
  starts_rolling: { framing: 'macro', seconds: 1.0, moment: true },
  keeps_slipping: { framing: 'macro', seconds: 1.0, moment: false },
  reaches_bottom: { framing: 'wide', seconds: 1.2, moment: true },
  reaches_top: { framing: 'wide', seconds: 1.2, moment: true },
  impact: { framing: 'medium', seconds: 0.6, moment: true },
}

export const CAMERA = {
  fov: 35,
  trackDamping: 3.2, // per second, how quickly tracking follows the body
  lookAhead: 0.25, // s of motion the camera leads by
  orbitSpeed: 0.12, // rad/s during the decomposition's slow orbit
}
