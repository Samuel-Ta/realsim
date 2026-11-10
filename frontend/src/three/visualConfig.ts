// The visual design system: every colour, material, arrow size and quality setting lives here,
// so no component invents its own style. A premium engineering lab: graphite, satin aluminium,
// brushed steel; only forces, motion and the active highlight are bright.

import type { ForceKind } from '../scene/SceneGraph'

export const BACKGROUND = '#121821'

export const FORCE_COLORS: Record<ForceKind, string> = {
  gravity: '#3ddc84',
  normal: '#ff9f43',
  friction: '#ff4d5e',
  tension: '#a66bff',
  applied: '#eef2f7',
  reaction: '#2ed3c6',
  spring: '#ffd166',
}

export const MOTION_COLORS = {
  velocity: '#4d9bff',
  acceleration: '#ffd84d',
  componentX: '#7cc4ff',
  componentY: '#ff6fa5',
  ghost: '#ffb547',
  trail: '#4d9bff',
  axisX: '#e8eef6',
  axisY: '#e8eef6',
}

export interface MaterialSpec {
  color: string
  roughness: number
  metalness: number
  clearcoat?: number
  clearcoatRoughness?: number
}

export const MATERIALS: Record<string, MaterialSpec> = {
  graphite: { color: '#1e242d', roughness: 0.88, metalness: 0.0 },
  aluminium_brushed: { color: '#8a94a1', roughness: 0.48, metalness: 0.65 },
  anodized_blue: { color: '#2f6fe0', roughness: 0.42, metalness: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.3 },
  rubber_orange: { color: '#ff7a2f', roughness: 0.55, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.4 },
  steel: { color: '#b9c2cc', roughness: 0.22, metalness: 1.0 },
  stripe: { color: '#f4f6f9', roughness: 0.5, metalness: 0.0 },
}

// Arrow geometry, as fractions of the scene size: one grammar for every force.
export const ARROW = {
  shaft: 0.0075,
  headLength: 0.045,
  headRadius: 0.02,
  marker: 0.011,
  breakGap: 0.03, // the gap drawn in a capped arrow
  glow: 3.2, // emissive intensity when highlighted: only these pass the bloom threshold
}

export type QualityTier = 'high' | 'medium' | 'low'

export interface QualitySettings {
  dpr: [number, number]
  shadowMapSize: number
  softShadows: boolean
  bloom: number // intensity; 0 = off (emissive colours are kept)
  segments: number // curve detail
}

export const QUALITY: Record<QualityTier, QualitySettings> = {
  high: { dpr: [1, 2], shadowMapSize: 2048, softShadows: true, bloom: 0.9, segments: 48 },
  medium: { dpr: [1, 1.5], shadowMapSize: 1024, softShadows: false, bloom: 0.6, segments: 32 },
  low: { dpr: [1, 1], shadowMapSize: 512, softShadows: false, bloom: 0, segments: 20 },
}

export const LABEL = {
  fontPx: 13,
  pad: 6, // gap between a label and what it labels, px
  leaderAfterPx: 10, // a moved label gets a leader line when it's this far from its anchor
}
