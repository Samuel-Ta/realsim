// One slider, many coordinated changes: Physical → Diagram → Analytical. Every property comes from
// the one normalised value, so the representation changes smoothly while reality (positions,
// sizes, orientations, forces) never does.

export interface ViewBlend {
  s: number // the slider plus the mode's bias, 0 … 2
  physicalMaterial: number // 1: full PBR
  diagramWireframe: number // edges and holographic overlay
  analyticalGeometry: number // schematic geometry, equations
  forceVisibility: number
  labelVisibility: number
  equationVisibility: number
  shadowIntensity: number
  environmentIntensity: number
  gridVisibility: number
  bodyOpacity: number
  slopeOpacity: number
  depthAwareForces: boolean // physical: forces respect occlusion; diagram/analytical: overlay
}

export const smootherstep = (x: number) => {
  const t = Math.min(Math.max(x, 0), 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

export function computeBlend(slider: number, bias = 0): ViewBlend {
  const s = Math.min(Math.max(slider + bias, 0), 2)
  const d = smootherstep(s) // 0 → 1 over physical → diagram
  const a = smootherstep(s - 1) // 0 → 1 over diagram → analytical
  return {
    s,
    physicalMaterial: 1 - 0.65 * d - 0.25 * a,
    diagramWireframe: d * (1 - 0.35 * a),
    analyticalGeometry: a,
    forceVisibility: smootherstep(s * 1.6),
    labelVisibility: smootherstep(s * 1.6),
    equationVisibility: a,
    shadowIntensity: 1 - 0.55 * d - 0.3 * a,
    environmentIntensity: 1 - 0.2 * d - 0.35 * a,
    gridVisibility: 0.45 + 0.4 * d + 0.15 * a,
    bodyOpacity: 1 - 0.55 * d - 0.15 * a,
    slopeOpacity: 1 - 0.3 * d - 0.25 * a,
    depthAwareForces: s < 0.35,
  }
}
