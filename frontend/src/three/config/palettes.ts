// Colour: one meaning per colour, the same in every environment and mode.
// Forces keep their established hues; only brightness and treatment change with the theme.

import type { ForceKind } from '../../scene/SceneGraph'

export const FORCE_COLORS: Record<ForceKind, string> = {
  gravity: '#55e6a5', // emerald
  normal: '#ffb45b', // amber
  friction: '#ff655d', // coral red
  tension: '#b58aff', // violet
  applied: '#eef2f7',
  reaction: '#2ed3c6', // turquoise
  spring: '#ffd166',
}

export const MOTION_COLORS = {
  velocity: '#53a9ff', // electric blue
  acceleration: '#ffe17a', // golden yellow
  componentX: '#64d7ff', // along: cyan
  componentY: '#ff82c8', // across: magenta
  ghost: '#ffbc65',
  trail: '#53a9ff',
  axis: '#cfe2ff',
  construction: '#e8f1ff',
  buddy: '#9fd3ff',
  contactStatic: '#ffb45b',
  contactKinetic: '#ff655d',
}

export const UI = {
  ink: '#e8eef6',
  muted: '#8b97a7',
  glass: 'rgba(12, 20, 34, 0.62)',
  glassBorder: 'rgba(140, 190, 255, 0.35)',
}
