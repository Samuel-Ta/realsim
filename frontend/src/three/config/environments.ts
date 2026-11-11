// The four environment identities. Each is decoration and lighting only: nothing here is a
// measurement (the platform grid is not a scale unless the scene says so).

export type EnvironmentId = 'observatory' | 'blueprint' | 'studio' | 'energy'

export interface EnvironmentSpec {
  id: EnvironmentId
  label: string
  background: [string, string] // sky dome: horizon, zenith
  fog: string
  glow: string // a soft radial glow behind the experiment
  platform: { color: string; roughness: number; metalness: number; clearcoat: number }
  grid: { color: string; strength: number; pulse: number; cell: number }
  axes: boolean // floating coordinate reference
  rings: boolean // floating geometric reference structures
  field: boolean // the energy field's drifting streams
  keyLight: number
  fill: number
  rim: { color: string; intensity: number }
  envIntensity: number
  warm: boolean
}

export const ENVIRONMENTS: Record<EnvironmentId, EnvironmentSpec> = {
  observatory: {
    id: 'observatory',
    label: 'Infinite Observatory',
    background: ['#0b1426', '#04060d'],
    fog: '#070b16',
    glow: '#1b3a6b',
    platform: { color: '#0e1828', roughness: 0.55, metalness: 0.25, clearcoat: 0.2 },
    grid: { color: '#5fa8ff', strength: 0.22, pulse: 0.25, cell: 0.5 },
    axes: true,
    rings: true,
    field: false,
    keyLight: 2.0,
    fill: 0.45,
    rim: { color: '#7fb2ff', intensity: 1.4 },
    envIntensity: 0.75,
    warm: false,
  },
  blueprint: {
    id: 'blueprint',
    label: 'Holographic Blueprint',
    background: ['#06192b', '#020810'],
    fog: '#041019',
    glow: '#0e4a66',
    platform: { color: '#04121d', roughness: 0.6, metalness: 0.1, clearcoat: 0.2 },
    grid: { color: '#3fe0ff', strength: 0.45, pulse: 0.35, cell: 0.25 },
    axes: true,
    rings: false,
    field: false,
    keyLight: 1.2,
    fill: 0.35,
    rim: { color: '#3fe0ff', intensity: 1.1 },
    envIntensity: 0.4,
    warm: false,
  },
  studio: {
    id: 'studio',
    label: 'Material Universe',
    background: ['#2a2420', '#120f0d'],
    fog: '#17130f',
    glow: '#5a3d22',
    platform: { color: '#2a2622', roughness: 0.6, metalness: 0.1, clearcoat: 0.2 },
    grid: { color: '#ffcf99', strength: 0.08, pulse: 0, cell: 0.5 },
    axes: false,
    rings: false,
    field: false,
    keyLight: 2.4,
    fill: 0.7,
    rim: { color: '#ffd8a8', intensity: 1.2 },
    envIntensity: 1.05,
    warm: true,
  },
  energy: {
    id: 'energy',
    label: 'Energy Field',
    background: ['#1a0d33', '#06030f'],
    fog: '#0c0618',
    glow: '#4a1f8a',
    platform: { color: '#130b24', roughness: 0.55, metalness: 0.25, clearcoat: 0.2 },
    grid: { color: '#b58aff', strength: 0.2, pulse: 0.5, cell: 0.5 },
    axes: false,
    rings: true,
    field: true,
    keyLight: 1.5,
    fill: 0.4,
    rim: { color: '#c79bff', intensity: 1.5 },
    envIntensity: 0.6,
    warm: false,
  },
}
