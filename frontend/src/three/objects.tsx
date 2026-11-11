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
import { Edges, PhysicalMaterial, useHoloDriver, useHoloMaterial } from './materials'
import type { Poses } from './view'
import { MOTION_COLORS } from './visualConfig'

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
  return (
    <group>
      <mesh geometry={geometry} castShadow receiveShadow>
        <PhysicalMaterial name={vis?.material ?? 'aluminium_brushed'} envId={look.envId} quality={look.quality} opacity={phys} />
      </mesh>
      <mesh geometry={geometry} material={holo} renderOrder={2} />
      <Edges geometry={geometry} opacity={Math.max(look.blend.diagramWireframe * 0.55, look.wireframe * 0.9, 0.12)} />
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
      <mesh geometry={geometry} castShadow>
        <PhysicalMaterial name={mat} envId={look.envId} quality={look.quality} opacity={opacity} />
      </mesh>
      {isBall && (
        // a stripe through the poles, so rolling is visible
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[obj.dimensions.radius * 1.002, obj.dimensions.radius * 0.07, 12, 64]} />
          <PhysicalMaterial name="stripe" envId={look.envId} quality={look.quality} opacity={opacity} />
        </mesh>
      )}
      <mesh geometry={geometry} material={holo} renderOrder={3} />
      <Edges geometry={geometry} opacity={Math.max(look.blend.diagramWireframe * 0.7, look.wireframe)} />
      {highlight && <HighlightShell radius={size * (isBall ? 0.56 : 0.95)} />}
    </group>
  )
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

/** A glass vacuum tube: an open cylinder standing on the ground, around the bodies inside it. */
export function Tube({ obj, look }: { obj: PhysicalObject; look: Look }) {
  const r = obj.dimensions.radius
  const h = obj.dimensions.height
  const geometry = useMemo(() => new THREE.CylinderGeometry(r, r, h, 64, 1, true), [r, h])
  const rim = useMemo(() => new THREE.TorusGeometry(r, r * 0.025, 8, 96), [r])
  const glass = 0.1 + 0.08 * (1 - look.blend.bodyOpacity)
  return (
    <group position={[obj.position[0], obj.position[1] + h / 2, obj.position[2]]}>
      <mesh geometry={geometry} renderOrder={1}>
        <meshPhysicalMaterial color="#b7d9ee" roughness={0.08} metalness={0} transparent opacity={glass} depthWrite={false} side={THREE.DoubleSide} envMapIntensity={0.8} clearcoat={1} />
      </mesh>
      <Edges geometry={geometry} opacity={Math.max(0.12, look.blend.diagramWireframe * 0.5)} />
      {[-h / 2, h / 2].map((y) => (
        <mesh key={y} geometry={rim} position={[0, y, 0]} rotation-x={Math.PI / 2}>
          <meshStandardMaterial color="#9fb6c8" metalness={0.9} roughness={0.3} />
        </mesh>
      ))}
    </group>
  )
}
