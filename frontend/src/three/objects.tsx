// The physical objects, procedural and restrained: graphite ground, brushed-aluminium wedge,
// anodized block, a ball with a stripe so its rotation shows. Poses come only from the timeline.

import { Grid, RoundedBox } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PhysicalObject, VisualObject } from '../scene/SceneGraph'
import { clamp01, type Poses } from './view'
import { MATERIALS, MOTION_COLORS } from './visualConfig'

function Material({ name, opacity = 1, ghost = false }: { name: string; opacity?: number; ghost?: boolean }) {
  const m = MATERIALS[name] ?? MATERIALS.aluminium_brushed
  if (ghost) {
    return <meshStandardMaterial color={MOTION_COLORS.ghost} emissive={MOTION_COLORS.ghost} emissiveIntensity={0.3} transparent opacity={Math.min(opacity, 0.3)} depthWrite={false} />
  }
  return (
    <meshPhysicalMaterial
      envMapIntensity={0.75}
      color={m.color}
      roughness={m.roughness}
      metalness={m.metalness}
      clearcoat={m.clearcoat ?? 0}
      clearcoatRoughness={m.clearcoatRoughness ?? 0}
      transparent
      opacity={opacity}
      depthWrite={opacity > 0.6}
    />
  )
}

export function Ground({ obj }: { obj: PhysicalObject }) {
  const w = obj.dimensions.width ?? 10
  const d = obj.dimensions.depth ?? 6
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[obj.position[0], -0.0005, 0]} receiveShadow>
        <planeGeometry args={[Math.max(w, d) * 40, Math.max(w, d) * 40]} />
        <Material name="graphite" />
      </mesh>
      <Grid
        position={[obj.position[0], 0.0005, 0]}
        args={[w * 3, d * 3]}
        cellSize={0.1}
        sectionSize={0.5}
        cellColor="#2a313b"
        sectionColor="#3c4654"
        cellThickness={0.6}
        sectionThickness={1}
        fadeDistance={Math.max(w, d) * 1.6}
        fadeStrength={1.5}
        infiniteGrid={false}
      />
    </group>
  )
}

export function Wedge({ obj, vis, opacity, ghost = false }: { obj: PhysicalObject; vis?: VisualObject; opacity: number; ghost?: boolean }) {
  const run = obj.dimensions.run
  const depth = obj.dimensions.depth
  // the slope is drawn a little past the start (`lead`), so a body starting at the top sits on it
  const lead = obj.dimensions.lead ?? 0
  const th = ((obj.dimensions.angle_deg ?? 0) * Math.PI) / 180
  const x0 = -lead * Math.cos(th)
  const h = obj.dimensions.height + lead * Math.sin(th)
  const geom = useMemo(() => {
    const s = new THREE.Shape()
    s.moveTo(x0, 0)
    s.lineTo(run, 0)
    s.lineTo(x0, h)
    s.lineTo(x0, 0)
    const bevel = Math.min(run, h, depth) * 0.012
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, steps: 1 })
    g.translate(0, 0, -depth / 2)
    g.computeVertexNormals()
    return g
  }, [run, h, depth, x0])
  return (
    <mesh geometry={geom} castShadow={!ghost} receiveShadow={!ghost}>
      <Material name={vis?.material ?? 'aluminium_brushed'} opacity={opacity} ghost={ghost} />
    </mesh>
  )
}

/** A dynamic body: block or ball, posed every frame from the timeline. */
export function Body({ obj, vis, poses, opacity, ghost = false, highlight = false }: { obj: PhysicalObject; vis?: VisualObject; poses: Poses; opacity: number; ghost?: boolean; highlight?: boolean }) {
  const ref = useRef<THREE.Group>(null)
  useFrame(() => {
    const pose = poses.bodies.get(obj.id)
    if (!ref.current || !pose) return
    ref.current.position.copy(pose.p)
    ref.current.quaternion.copy(pose.q)
  })
  const mat = vis?.material ?? 'anodized_blue'
  if (obj.type === 'ball') {
    const r = obj.dimensions.radius
    return (
      <group ref={ref}>
        <mesh castShadow={!ghost}>
          <sphereGeometry args={[r, 48, 32]} />
          <Material name={mat} opacity={opacity} ghost={ghost} />
        </mesh>
        {!ghost && (
          // a stripe through the poles, so rolling is visible
          <mesh rotation-x={Math.PI / 2}>
            <torusGeometry args={[r * 1.002, r * 0.07, 12, 64]} />
            <Material name="stripe" opacity={opacity} />
          </mesh>
        )}
        {highlight && <HighlightShell radius={r * 1.12} />}
      </group>
    )
  }
  const side = obj.dimensions.side
  return (
    <group ref={ref}>
      <RoundedBox args={[side, side, side * 1.3]} radius={side * 0.08} smoothness={4} castShadow={!ghost}>
        <Material name={mat} opacity={opacity} ghost={ghost} />
      </RoundedBox>
      {highlight && <HighlightShell radius={side * 0.95} />}
    </group>
  )
}

function HighlightShell({ radius }: { radius: number }) {
  const ref = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.opacity = 0.1 + 0.06 * Math.sin(clock.elapsedTime * 3)
  })
  return (
    <mesh>
      <sphereGeometry args={[radius, 32, 16]} />
      <meshBasicMaterial ref={ref} color="#9cc8ff" transparent opacity={0.12} depthWrite={false} side={THREE.BackSide} />
    </mesh>
  )
}

/** A glowing strip along the contact, when the lesson highlights it. */
export function ContactGlow({ point, normal, size, strength }: { point: THREE.Vector3; normal: THREE.Vector3; size: number; strength: number }) {
  const ref = useRef<THREE.Mesh>(null)
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal.clone().normalize()), [normal])
  useFrame(({ clock }) => {
    if (!ref.current) return
    ref.current.position.copy(point)
    const m = ref.current.material as THREE.MeshStandardMaterial
    m.opacity = clamp01(strength) * (0.55 + 0.25 * Math.sin(clock.elapsedTime * 4))
  })
  return (
    <mesh ref={ref} quaternion={q}>
      <cylinderGeometry args={[size * 0.5, size * 0.5, size * 0.02, 48]} />
      <meshStandardMaterial color="#ff4d5e" emissive="#ff4d5e" emissiveIntensity={2.2} transparent opacity={0} depthWrite={false} toneMapped={false} />
    </mesh>
  )
}
