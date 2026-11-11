// The visual intelligence system's entry point: identity, palette, environments, materials, force and
// motion grammar, spatial UI, camera and rendering, each in config/. Components import from here.
//
// Every visual element states what it encodes (see truth/encodings.ts): a physical result, an input,
// or a purely visual parameter. Nothing here may change a physical value.

export * from './config/environments'
export * from './config/grammar'
export * from './config/materials'
export * from './config/palettes'
export * from './config/rendering'

export const IDENTITY = {
  name: 'RealSim',
  aesthetic: 'Living Physics',
  tagline: 'See the forces. Feel the motion. Understand the mathematics.',
}

export const BACKGROUND = '#070b16'

/** The visual modes: presets that consume the same scene graph, never separate physics. */
export type VisualMode = 'physical' | 'studio' | 'vector' | 'energy' | 'blueprint' | 'teaching'

export interface ModePreset {
  id: VisualMode
  label: string
  environment: 'observatory' | 'blueprint' | 'studio' | 'energy'
  blendBias: number // added to the view slider (0 physical … 2 analytical)
  emphasis: { forces: number; trails: number; particles: number; contact: number; buddy: number; wireframe: number }
  cinematic: boolean // event-aware camera and physics moments
}

export const MODES: Record<VisualMode, ModePreset> = {
  physical: {
    id: 'physical', label: 'Physical reality', environment: 'observatory', blendBias: 0,
    emphasis: { forces: 1, trails: 1, particles: 1, contact: 1, buddy: 1, wireframe: 0 }, cinematic: true,
  },
  studio: {
    id: 'studio', label: 'Material studio', environment: 'studio', blendBias: 0,
    emphasis: { forces: 0.9, trails: 0.7, particles: 0.6, contact: 0.7, buddy: 0.8, wireframe: 0 }, cinematic: true,
  },
  vector: {
    id: 'vector', label: 'Vector space', environment: 'observatory', blendBias: 0.9,
    emphasis: { forces: 1.25, trails: 0.6, particles: 0.3, contact: 0.6, buddy: 0.8, wireframe: 0.6 }, cinematic: false,
  },
  energy: {
    id: 'energy', label: 'Energy field', environment: 'energy', blendBias: 0.3,
    emphasis: { forces: 0.9, trails: 1.5, particles: 1.8, contact: 1.6, buddy: 0.8, wireframe: 0 }, cinematic: true,
  },
  blueprint: {
    id: 'blueprint', label: 'Structural blueprint', environment: 'blueprint', blendBias: 1.1,
    emphasis: { forces: 1, trails: 0.5, particles: 0, contact: 0.5, buddy: 0.6, wireframe: 1 }, cinematic: false,
  },
  teaching: {
    id: 'teaching', label: 'Teaching space', environment: 'observatory', blendBias: 0.4,
    emphasis: { forces: 1.1, trails: 1, particles: 0.8, contact: 1.1, buddy: 1.5, wireframe: 0.3 }, cinematic: true,
  },
}
