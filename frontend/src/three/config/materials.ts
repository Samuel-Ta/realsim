// The material library: physically based, restrained, never glowing (glow belongs to forces and motion).

export interface MaterialSpec {
  color: string
  roughness: number
  metalness: number
  clearcoat?: number
  clearcoatRoughness?: number
  anisotropy?: number // brushed metal (MeshPhysicalMaterial.anisotropy)
  iridescence?: number // thin-film colour shift with angle
  iridescenceIOR?: number
  transmission?: number // frosted glass
  thickness?: number
  ior?: number
  sheen?: number
}

export const MATERIALS: Record<string, MaterialSpec> = {
  // surfaces
  graphite: { color: '#1e242d', roughness: 0.88, metalness: 0 },
  aluminium_brushed: { color: '#8a94a1', roughness: 0.42, metalness: 0.8, anisotropy: 0.65 },
  satin_aluminium: { color: '#8c97a6', roughness: 0.5, metalness: 0.7, anisotropy: 0.6, clearcoat: 0.1 },
  ceramic: { color: '#e9e4dc', roughness: 0.28, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.15 },
  // bodies
  anodized_blue: { color: '#2f6fe0', roughness: 0.4, metalness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.3 },
  iridescent_carbon: { color: '#3b5a8f', roughness: 0.3, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.15, iridescence: 0.9, iridescenceIOR: 1.5 },
  rubber_orange: { color: '#ff7a2f', roughness: 0.55, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.4, sheen: 0.4 },
  steel: { color: '#b9c2cc', roughness: 0.22, metalness: 1 },
  frosted_glass: { color: '#b7d9ee', roughness: 0.28, metalness: 0, transmission: 0.85, thickness: 0.4, ior: 1.45 },
  stripe: { color: '#f4f6f9', roughness: 0.5, metalness: 0 },
}

/** Which material each object uses in each environment (environment id -> visual material id -> material). */
export const MATERIAL_THEMES: Record<string, Record<string, string>> = {
  observatory: { aluminium_brushed: 'satin_aluminium', anodized_blue: 'iridescent_carbon', rubber_orange: 'rubber_orange' },
  blueprint: { aluminium_brushed: 'satin_aluminium', anodized_blue: 'anodized_blue', rubber_orange: 'rubber_orange' },
  studio: { aluminium_brushed: 'ceramic', anodized_blue: 'iridescent_carbon', rubber_orange: 'rubber_orange' },
  energy: { aluminium_brushed: 'satin_aluminium', anodized_blue: 'iridescent_carbon', rubber_orange: 'rubber_orange' },
}
