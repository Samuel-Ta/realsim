// The physical objects: a precision slope and the body on it. Each is drawn three ways at once:
// physical PBR, a holographic overlay and edge lines; the view blend sets how much of each shows.
// Poses come only from the timeline.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { PhysicalObject, VisualObject } from '../scene/SceneGraph'
import type { ViewBlend } from './blend'
import type { QualitySettings } from './config/rendering'
import { Edges, useHoloDriver, useHoloMaterial } from './materials'
import type { Poses } from './view'
import { MOTION_COLORS } from './visualConfig'
import { materials as studioMaterials, textures as studioTextures } from '../shorts/cutaway'

/** The explainer look: real materials (oak, brass, steel, glass), each a private copy so its opacity can follow the view blend. */
function useStudio<T extends THREE.Material>(make: () => T, opacity: number) {
  const m = useMemo(make, []) // eslint-disable-line react-hooks/exhaustive-deps
  m.transparent = opacity < 0.999 || m.userData.glass === true
  m.opacity = m.userData.glass ? m.userData.base * opacity : opacity
  m.depthWrite = !m.transparent
  return m
}

/** Oak for the slope, with the grain running along it (texture scaled to the scene's size). */
function oakFor(size: number) {
  const base = studioMaterials().oakBlock
  const m = base.clone()
  const map = studioTextures().oak.clone()
  map.needsUpdate = true
  map.repeat.set(1.2 / size, 2.4 / size)
  m.map = map
  m.color.set('#a8754a') // a darker, oiled finish, so the ramp stands off the light oak floor
  return m
}

interface Look {
  envId: string
  quality: QualitySettings
  blend: ViewBlend
  wireframe: number // the mode's emphasis on technical edges
  scanAt: number
}

export function wedgeGeometry(obj: PhysicalObject) {
  const run = obj.dimensions.run
  const depth = obj.dimensions.depth
  // the slope is drawn a little past the start (`lead`), so a body starting at the top sits on it
  const lead = obj.dimensions.lead ?? 0
  const th = ((obj.dimensions.angle_deg ?? 0) * Math.PI) / 180
  const x0 = -lead * Math.cos(th)
  const h = obj.dimensions.height + lead * Math.sin(th)
  const s = new THREE.Shape()
  s.moveTo(x0, 0)
  s.lineTo(run, 0)
  s.lineTo(x0, h)
  s.lineTo(x0, 0)
  const bevel = Math.min(run, h, depth) * 0.012
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, steps: 1 })
  g.translate(0, 0, -depth / 2)
  g.computeVertexNormals()
  return { geometry: g, height: h }
}

export function Wedge({ obj, vis, look, ghost = false }: { obj: PhysicalObject; vis?: VisualObject; look: Look; ghost?: boolean }) {
  const { geometry, height } = useMemo(() => wedgeGeometry(obj), [obj])
  const holo = useHoloMaterial('#6fd8ff')
  const reveal = ghost ? 0 : Math.max(look.blend.diagramWireframe * 0.7, look.wireframe * 0.6)
  useHoloDriver(holo, reveal, look.scanAt, () => [0, height])
  if (ghost) {
    return (
      <group>
        <mesh geometry={geometry}>
          <meshBasicMaterial color={MOTION_COLORS.ghost} transparent opacity={0.06} depthWrite={false} />
        </mesh>
        <Edges geometry={geometry} opacity={0.35} color={MOTION_COLORS.ghost} />
      </group>
    )
  }
  const phys = look.blend.slopeOpacity * (1 - 0.6 * look.wireframe)
  return <Ramp obj={obj} geometry={geometry} height={height} phys={phys} holo={holo} look={look} vis={vis} />
}

/** The slope as a real piece of lab kit: an oak ramp on a slate base, with a brass protractor at its foot. */
function Ramp({ obj, geometry, height, phys, holo, look }: { obj: PhysicalObject; geometry: THREE.BufferGeometry; height: number; phys: number; holo: THREE.Material; look: Look; vis?: VisualObject }) {
  const run = obj.dimensions.run
  const depth = obj.dimensions.depth
  const th = ((obj.dimensions.angle_deg ?? 0) * Math.PI) / 180
  const size = Math.max(run, height)
  const oak = useStudio(() => oakFor(size), phys)
  const slate = useStudio(() => studioMaterials().slate.clone(), phys)
  const brass = useStudio(() => studioMaterials().brass.clone(), phys)
  const lead = obj.dimensions.lead ?? 0
  const x0 = -lead * Math.cos(th)
  const R = Math.min(run, height / Math.max(Math.tan(th), 0.05)) * 0.32
  return (
    <group>
      <mesh geometry={geometry} material={oak} castShadow receiveShadow />
      {/* slate base under the ramp */}
      <mesh position={[(x0 + run) / 2, size * 0.001, 0]} material={slate} receiveShadow castShadow>
        <boxGeometry args={[run - x0 + size * 0.12, size * 0.004, depth + size * 0.12]} />
      </mesh>
      {/* brass protractor arc marking the angle at the foot of the slope */}
      {th > 0.02 && (
        <mesh position={[run, size * 0.004, depth / 2 + size * 0.01]} material={brass}>
          <ringGeometry args={[R, R + size * 0.008, 48, 1, Math.PI - th, th]} />
        </mesh>
      )}
      <mesh geometry={geometry} material={holo} renderOrder={2} />
      <Edges geometry={geometry} opacity={Math.max(look.blend.diagramWireframe * 0.55, look.wireframe * 0.9)} />
    </group>
  )
}

/** A dynamic body: block or ball, posed every frame from the timeline. */
export function Body({ obj, vis, poses, look, ghost = false, highlight = false, dim = 1 }: { obj: PhysicalObject; vis?: VisualObject; poses: Poses; look: Look; ghost?: boolean; highlight?: boolean; dim?: number }) {
  const ref = useRef<THREE.Group>(null)
  const isBall = obj.type === 'ball'
  const geometry = useMemo(() => {
    if (isBall) return new THREE.SphereGeometry(obj.dimensions.radius, look.quality.segments, Math.round(look.quality.segments * 0.66))
    const s = obj.dimensions.side
    return new RoundedBoxGeometry(s, s, s * 1.3, 4, s * 0.08)
  }, [isBall, obj.dimensions.radius, obj.dimensions.side, look.quality.segments])
  const holo = useHoloMaterial(isBall ? '#ffb48a' : '#7fd0ff')
  const size = isBall ? obj.dimensions.radius * 2 : obj.dimensions.side
  useFrame(() => {
    const pose = poses.bodies.get(obj.id)
    if (!ref.current || !pose) return
    ref.current.position.copy(pose.p)
    ref.current.quaternion.copy(pose.q)
  })
  useHoloDriver(holo, ghost ? 0 : Math.max(look.blend.diagramWireframe * 0.8, look.wireframe * 0.6), look.scanAt, () => {
    const y = poses.bodies.get(obj.id)?.p.y ?? 0
    return [y - size, y + size]
  })
  if (ghost) {
    return (
      <group ref={ref}>
        <mesh geometry={geometry}>
          <meshStandardMaterial color={MOTION_COLORS.ghost} emissive={MOTION_COLORS.ghost} emissiveIntensity={0.35} transparent opacity={0.28} depthWrite={false} />
        </mesh>
        <Edges geometry={geometry} opacity={0.5} color={MOTION_COLORS.ghost} />
      </group>
    )
  }
  const opacity = look.blend.bodyOpacity * dim * (1 - 0.5 * look.wireframe)
  const mat = vis?.material ?? (isBall ? 'rubber_orange' : 'anodized_blue')
  return (
    <group ref={ref}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <BodyMaterial name={mat} isBall={isBall} opacity={opacity} />
      </mesh>
      {isBall && (
        // a stripe through the poles, so rolling is visible
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[obj.dimensions.radius * 1.002, obj.dimensions.radius * 0.05, 12, 64]} />
          <meshPhysicalMaterial color="#2a2522" roughness={0.5} transparent={opacity < 1} opacity={opacity} />
        </mesh>
      )}
      <mesh geometry={geometry} material={holo} renderOrder={3} />
      <Edges geometry={geometry} opacity={Math.max(look.blend.diagramWireframe * 0.7, look.wireframe)} />
      {highlight && <HighlightShell radius={size * (isBall ? 0.56 : 0.95)} />}
    </group>
  )
}

/** Real materials for the bodies: polished steel, orange rubber, a varnished wooden block. */
function BodyMaterial({ name, isBall, opacity }: { name: string; isBall: boolean; opacity: number }) {
  const m = useMemo(() => {
    const st = studioMaterials()
    if (name.includes('steel') || name.includes('chrome') || name.includes('iron')) return st.steel.clone()
    if (name.includes('brass') || name.includes('gold')) return st.brass.clone()
    if (name.includes('copper')) return st.copper.clone()
    if (isBall) {
      const col = name.includes('blue') ? '#3c6fd1' : name.includes('green') ? '#3f9b5c' : name.includes('red') ? '#c8392e' : '#e8742e'
      return new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25 })
    }
    return new THREE.MeshPhysicalMaterial({ color: '#b98a5c', roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.3 })
  }, [name, isBall])
  m.transparent = opacity < 0.999
  m.opacity = opacity
  m.depthWrite = !m.transparent
  return <primitive object={m} attach="material" />
}

function HighlightShell({ radius }: { radius: number }) {
  const ref = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.opacity = 0.08 + 0.05 * Math.sin(clock.elapsedTime * 3)
  })
  return (
    <mesh>
      <sphereGeometry args={[radius, 32, 16]} />
      <meshBasicMaterial ref={ref} color="#9cc8ff" transparent opacity={0.1} depthWrite={false} side={THREE.BackSide} />
    </mesh>
  )
}

/** A glass vacuum tube with brass end caps on a slate plinth, and a brass metre scale beside it. */
export function Tube({ obj, look }: { obj: PhysicalObject; look: Look }) {
  const r = obj.dimensions.radius
  const h = obj.dimensions.height
  const geometry = useMemo(() => new THREE.CylinderGeometry(r, r, h, 64, 1, true), [r, h])
  const glass = useMemo(() => {
    const g = studioMaterials().glass.clone()
    g.side = THREE.DoubleSide
    g.envMapIntensity = 0.7 // clear glass: a sheen at the edges, not a milky wall
    return g
  }, [])
  glass.opacity = 0.07 + 0.1 * (1 - look.blend.bodyOpacity)
  const brass = studioMaterials().brass
  const slate = studioMaterials().slate
  const cap = r * 0.12
  const ticks = useMemo(() => Array.from({ length: Math.floor(h) + 1 }, (_, i) => i), [h])
  return (
    <group position={[obj.position[0], obj.position[1] + h / 2, obj.position[2]]}>
      <mesh geometry={geometry} material={glass} renderOrder={1} />
      <Edges geometry={geometry} opacity={look.blend.diagramWireframe * 0.5} />
      {/* brass end caps (the top one leaves the inside visible from above), on a slate plinth */}
      <mesh position={[0, h / 2 + cap / 2, 0]} material={brass} castShadow>
        <cylinderGeometry args={[r * 1.12, r * 1.12, cap, 64, 1, true]} />
      </mesh>
      <mesh position={[0, h / 2 + cap, 0]} rotation-x={-Math.PI / 2} material={brass}>
        <ringGeometry args={[r * 0.7, r * 1.12, 64]} />
      </mesh>
      <mesh position={[0, -h / 2 + cap / 2, 0]} material={brass} castShadow receiveShadow>
        <cylinderGeometry args={[r * 1.12, r * 1.12, cap, 64]} />
      </mesh>
      <mesh position={[0, -h / 2 - cap * 0.6, 0]} material={slate} receiveShadow castShadow>
        <boxGeometry args={[r * 2.8, cap * 1.2, r * 2.8]} />
      </mesh>
      {/* a brass metre scale, one mark per metre */}
      <group position={[-r * 1.45, -h / 2, -r * 0.2]}>
        <mesh position={[0, h / 2, 0]} material={brass} castShadow>
          <boxGeometry args={[r * 0.08, h, r * 0.08]} />
        </mesh>
        {ticks.map((i) => (
          <mesh key={i} position={[r * 0.08, i, 0]} material={brass}>
            <boxGeometry args={[i % 5 === 0 ? r * 0.3 : r * 0.16, r * 0.03, r * 0.05]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}
