// The material library: themed physical materials (by environment and quality tier), the
// holographic overlay that the view slider reveals, and edge wireframes for the blueprint.

import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { MATERIAL_THEMES, MATERIALS } from './config/materials'
import type { QualitySettings } from './config/rendering'
import { MOTION_COLORS } from './config/palettes'

export function themed(name: string, envId: string): string {
  return MATERIAL_THEMES[envId]?.[name] ?? name
}

/** A physical (PBR) material, as rich as the quality tier allows. Transparent-capable, never glowing. */
export function PhysicalMaterial({ name, envId, quality, opacity = 1 }: { name: string; envId: string; quality: QualitySettings; opacity?: number }) {
  const m = MATERIALS[themed(name, envId)] ?? MATERIALS.aluminium_brushed
  if (quality.materials === 'simplified') {
    return <meshStandardMaterial color={m.color} roughness={m.roughness} metalness={m.metalness} transparent opacity={opacity} depthWrite={opacity > 0.6} />
  }
  const full = quality.materials === 'full'
  return (
    <meshPhysicalMaterial
      color={m.color}
      roughness={m.roughness}
      metalness={m.metalness}
      clearcoat={m.clearcoat ?? 0}
      clearcoatRoughness={m.clearcoatRoughness ?? 0}
      anisotropy={full ? (m.anisotropy ?? 0) : 0}
      iridescence={full ? (m.iridescence ?? 0) : 0}
      iridescenceIOR={m.iridescenceIOR ?? 1.3}
      transmission={full ? (m.transmission ?? 0) : 0}
      thickness={m.thickness ?? 0}
      ior={m.ior ?? 1.5}
      sheen={m.sheen ?? 0}
      envMapIntensity={quality.reflections ? 0.85 : 0.2}
      transparent
      opacity={opacity}
      depthWrite={opacity > 0.6}
    />
  )
}

/**
 * The holographic overlay: Fresnel edges, fine scan lines and a bright band that sweeps over the
 * object when the view changes. It changes how the object is drawn, never where it is.
 */
export function useHoloMaterial(color: string = '#6fd8ff') {
  return useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uReveal: { value: 0 },
          uScanY: { value: -1e3 },
          uBand: { value: 0 },
          uTime: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vN; varying vec3 vView; varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            vN = normalize(mat3(modelMatrix) * normal);
            vView = normalize(cameraPosition - w.xyz);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; uniform float uReveal; uniform float uScanY; uniform float uBand; uniform float uTime;
          varying vec3 vN; varying vec3 vView; varying vec3 vWorld;
          void main() {
            float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 2.4);
            float scan = step(0.86, fract(vWorld.y * 38.0 + uTime * 0.25)) * 0.22;
            float band = exp(-pow((vWorld.y - uScanY) * 18.0, 2.0)) * uBand;
            float a = (fres * 0.85 + scan + 0.04) * uReveal + band * 0.9;
            gl_FragColor = vec4(uColor * (1.0 + band * 2.5), a);
          }`,
      }),
    [color],
  )
}

/** Drives a holographic material: reveal amount, and the scan band's sweep (bottom → top) after the slider moves. */
export function useHoloDriver(mat: THREE.ShaderMaterial, reveal: number, scanAt: number, range: () => [number, number]) {
  useFrame(({ clock }) => {
    const [y0, y1] = range()
    mat.uniforms.uTime.value = clock.elapsedTime
    mat.uniforms.uReveal.value = reveal
    const since = (performance.now() - scanAt) / 900 // the band takes 0.9 s to sweep
    if (since >= 0 && since <= 1) {
      mat.uniforms.uScanY.value = y0 + (y1 - y0) * since
      mat.uniforms.uBand.value = Math.sin(Math.PI * since)
    } else mat.uniforms.uBand.value = 0
  })
}

/** Crisp edge lines of a geometry (the blueprint's technical drawing). */
export function Edges({ geometry, opacity, color = MOTION_COLORS.axis }: { geometry: THREE.BufferGeometry; opacity: number; color?: string }) {
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry, 25), [geometry])
  if (opacity <= 0.01) return null
  return (
    <lineSegments geometry={edges}>
      <lineBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </lineSegments>
  )
}
