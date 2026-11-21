// The homepage's physics lab, after a modern teaching lab: long island benches (black resin tops on pale
// cabinets with dark toe kicks), plain benches behind, square columns, rows of ceiling
// light panels, extraction arms, and a glossy floor that mirrors it all. Coloured in igloo.inc's cool
// blue-greys, with a light haze for depth. Decoration only: nothing here reads or writes physics.

import { ContactShadows, MeshReflectorMaterial } from '@react-three/drei'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

/** How far the camera is through a trip between two labs: 0 at a lab, 1 halfway. Written by the camera. */
export const transition = { current: 0 }

// igloo.inc's palette, lightened for a room
export const WALL = '#c6cbd4'
export const HAZE = '#a9aeb9'
const CABINET = '#dfe2e8'
const CABINET_DOOR = '#e9ecf0'
const RESIN = '#17191d'
const KICK = '#2b2e35'
const METAL = '#9aa1ab'

export const FLOOR_Y = -1.35 // the room floor; the main bench top (where the experiments stand) is y = 0
const CEIL_Y = FLOOR_Y + 8
const BENCH_DEPTH = 3.6

/** Many copies of one box, in one draw call. */
function Boxes({ items, color, roughness = 0.55, metalness = 0, emissive = 0 }: { items: { p: [number, number, number]; s: [number, number, number] }[]; color: string; roughness?: number; metalness?: number; emissive?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    const o = new THREE.Object3D()
    items.forEach((it, i) => {
      o.position.set(...it.p)
      o.scale.set(...it.s)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    })
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }, [items])
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} castShadow receiveShadow frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} emissive={emissive ? '#ffffff' : '#000000'} emissiveIntensity={emissive} />
    </instancedMesh>
  )
}

/** One island bench along x: resin top at `top`, cabinets with doors and drawers, a dark toe kick. */
function islandParts(x0: number, x1: number, z: number, depth: number, top: number, detail = true) {
  const h = top - FLOOR_Y
  const len = x1 - x0
  const cx = (x0 + x1) / 2
  const resin = [{ p: [cx, top - 0.04, z] as [number, number, number], s: [len, 0.08, depth] as [number, number, number] }]
  const body = [{ p: [cx, FLOOR_Y + 0.12 + (h - 0.2 - 0.12) / 2, z] as [number, number, number], s: [len - 0.1, h - 0.2 - 0.12, depth - 0.3] as [number, number, number] }]
  const kick = [{ p: [cx, FLOOR_Y + 0.06, z] as [number, number, number], s: [len - 0.12, 0.12, depth - 0.36] as [number, number, number] }]
  const doors: { p: [number, number, number]; s: [number, number, number] }[] = []
  const handles: { p: [number, number, number]; s: [number, number, number] }[] = []
  if (!detail) return { resin, body, kick, doors, handles } // plain fronts: a calm background
  const unit = 2.4 // wide, simple doors
  const n = Math.max(1, Math.floor(len / unit))
  const w = len / n
  for (const side of [1, -1]) {
    const fz = z + side * (depth / 2 - 0.14)
    for (let i = 0; i < n; i++) {
      const x = x0 + w * (i + 0.5)
      const dh = h - 0.36
      const dy = FLOOR_Y + 0.14 + dh / 2
      doors.push({ p: [x, dy, fz], s: [w - 0.05, dh, 0.03] })
      handles.push({ p: [x + w / 2 - 0.15, dy + dh / 2 - 0.25, fz + side * 0.03], s: [0.03, 0.3, 0.03] })
    }
  }
  return { resin, body, kick, doors, handles }
}

/** An extraction arm hanging from the ceiling over a bench: a pipe, two elbows and a hood. */
function ExtractionArm({ x, z, top }: { x: number; z: number; top: number }) {
  const white = <meshStandardMaterial color="#eef0f3" roughness={0.4} />
  const joint = <meshStandardMaterial color={KICK} roughness={0.5} />
  const y0 = CEIL_Y
  const y1 = top + 3.1
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, (y0 + y1) / 2, 0]}>
        <cylinderGeometry args={[0.09, 0.09, y0 - y1, 16]} />
        {white}
      </mesh>
      <mesh position={[0, y1, 0]}>
        <sphereGeometry args={[0.14, 16, 12]} />
        {joint}
      </mesh>
      <mesh position={[0.45, y1 - 0.35, 0]} rotation-z={Math.PI / 4}>
        <cylinderGeometry args={[0.08, 0.08, 1.25, 16]} />
        {white}
      </mesh>
      <mesh position={[0.9, y1 - 0.8, 0]}>
        <sphereGeometry args={[0.12, 16, 12]} />
        {joint}
      </mesh>
      <mesh position={[0.9, y1 - 1.15, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 0.6, 16]} />
        {white}
      </mesh>
      <mesh position={[0.9, y1 - 1.55, 0]}>
        <coneGeometry args={[0.38, 0.4, 24, 1, true]} />
        <meshStandardMaterial color="#f4f6f8" roughness={0.3} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

/** A soft spotlight straight down onto an experiment. */
function ExperimentSpot({ at, size }: { at: THREE.Vector3; size: number }) {
  const light = useMemo(() => {
    const l = new THREE.SpotLight('#ffffff', 60, 0, Math.PI / 6, 0.85, 1.4)
    l.castShadow = false
    return l
  }, [])
  light.position.set(at.x, CEIL_Y - 0.4, at.z + 1.5)
  light.target.position.set(at.x, 0.5, at.z)
  light.angle = Math.min(Math.PI / 4, Math.atan((Math.max(3, size) * 0.75) / (CEIL_Y - 0.4)))
  return (
    <>
      <primitive object={light} />
      <primitive object={light.target} />
    </>
  )
}

export interface RoomStation {
  name: string
  anchor: THREE.Vector3
  size: number
}

/** The whole room. It is built once along the full tour; the contact shadows follow the current lab. */
export function LabRoom({ stations, gap, near, reflect }: { stations: RoomStation[]; gap: number; near: number; glass: boolean; reflect: boolean }) {
  const span = (stations.length - 1) * gap
  const x0 = -gap / 2 - 6
  const x1 = span + gap / 2 + 6
  const length = x1 - x0 + 60
  const cx = (x0 + x1) / 2

  const parts = useMemo(() => {
    // the main island the experiments stand on (top at y = 0), with a gap for a walkway between labs
    const islands: ReturnType<typeof islandParts>[] = []
    for (let i = 0; i < stations.length; i++) {
      const ax = stations[i].anchor.x
      islands.push(islandParts(ax - gap / 2 + 1.2, ax + gap / 2 - 1.2, 0, BENCH_DEPTH, 0))
    }
    // two plain background rows, receding into the haze
    const rows = [-9, -16]
    for (const z of rows) {
      for (let x = x0 - 10; x < x1 + 10; x += 13) {
        islands.push(islandParts(x, x + 11, z, BENCH_DEPTH, 0, false))
      }
    }
    const pick = <K extends keyof ReturnType<typeof islandParts>>(k: K) => islands.flatMap((p) => p[k])
    const columns: { p: [number, number, number]; s: [number, number, number] }[] = []
    for (let x = x0; x < x1 + 10; x += gap) {
      for (const z of [-5.2]) columns.push({ p: [x + gap / 2, (FLOOR_Y + CEIL_Y) / 2, z], s: [0.9, CEIL_Y - FLOOR_Y, 0.9] })
    }
    const panels: { p: [number, number, number]; s: [number, number, number] }[] = []
    for (let z = -28; z <= 8; z += 4.5) for (let x = x0 - 20; x < x1 + 20; x += 4.2) panels.push({ p: [x, CEIL_Y - 0.03, z], s: [2.6, 0.04, 1.1] })
    return {
      resin: pick('resin'),
      body: pick('body'),
      kick: pick('kick'),
      doors: pick('doors'),
      handles: pick('handles'),
      columns,
      panels,
    }
  }, [stations, gap, x0, x1])

  return (
    <group>
      {/* glossy epoxy floor that mirrors the room, as in a new lab */}
      <mesh rotation-x={-Math.PI / 2} position={[cx, FLOOR_Y, -10]} receiveShadow>
        <planeGeometry args={[length, 80]} />
        {reflect ? (
          <MeshReflectorMaterial blur={[200, 60]} resolution={1024} mixBlur={0.6} mixStrength={2.2} roughness={0.35} depthScale={0.6} minDepthThreshold={0.4} maxDepthThreshold={1.6} color="#a3a9b4" metalness={0.3} mirror={0.75} />
        ) : (
          <meshPhysicalMaterial color="#a3a9b4" roughness={0.3} clearcoat={1} clearcoatRoughness={0.15} />
        )}
      </mesh>
      {/* far wall and ceiling, softly self-lit so the room reads light grey */}
      <mesh position={[cx, (FLOOR_Y + CEIL_Y) / 2, -32]}>
        <planeGeometry args={[length, CEIL_Y - FLOOR_Y]} />
        <meshStandardMaterial color={WALL} roughness={0.9} emissive="#ffffff" emissiveIntensity={0.18} />
      </mesh>
      <mesh position={[cx, CEIL_Y, -10]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[length, 80]} />
        <meshStandardMaterial color="#d2d6dd" roughness={0.95} side={THREE.DoubleSide} emissive="#ffffff" emissiveIntensity={0.16} />
      </mesh>

      <Boxes items={parts.resin} color={RESIN} roughness={0.28} />
      <Boxes items={parts.body} color={CABINET} roughness={0.6} emissive={0.05} />
      <Boxes items={parts.doors} color={CABINET_DOOR} roughness={0.45} emissive={0.07} />
      <Boxes items={parts.handles} color={METAL} roughness={0.3} metalness={0.9} />
      <Boxes items={parts.kick} color={KICK} roughness={0.6} />
      <Boxes items={parts.columns} color="#d8dce2" roughness={0.8} emissive={0.08} />
      {/* ceiling light panels: plain bright rectangles */}
      <instancedMesh
        args={[undefined, undefined, parts.panels.length]}
        frustumCulled={false}
        ref={(m) => {
          if (!m) return
          const o = new THREE.Object3D()
          parts.panels.forEach((it, i) => {
            o.position.set(...it.p)
            o.scale.set(...it.s)
            o.updateMatrix()
            m.setMatrixAt(i, o.matrix)
          })
          m.instanceMatrix.needsUpdate = true
        }}
      >
        <boxGeometry args={[1, 1, 1]} />
        {/* soft, not glaring: the panels light the room without pulling the eye */}
        <meshBasicMaterial color="#e4e8ee" />
      </instancedMesh>

      {/* extraction arms over the walkways between labs */}
      {stations.map((st) => (
        <ExtractionArm key={st.name} x={st.anchor.x + gap / 2 - 2.4} z={-0.4} top={0} />
      ))}

      {/* a spotlight from above pools light on the current experiment, so it is the brightest thing in view */}
      {stations[near] && <ExperimentSpot key={`spot-${near}`} at={stations[near].anchor} size={stations[near].size} />}
      {/* soft contact shadows on the current bench */}
      {stations[near] && (
        <ContactShadows key={near} position={[stations[near].anchor.x, 0.002, 0]} scale={[gap - 2.4, BENCH_DEPTH]} blur={2.4} opacity={0.6} far={3} resolution={512} frames={Infinity} />
      )}
    </group>
  )
}
