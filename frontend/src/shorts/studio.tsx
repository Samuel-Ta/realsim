// The room every Short is filmed in: an oak desk, a plaster wall with tall windows far behind, warm
// low sun through window bars, soft fill. Units are centimetres. `extent` is how much of the desk the
// sun's shadows must cover.

import { Environment, Lightformer } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { textures } from './cutaway'
import type { V3 } from './types'

// ---------- the room ----------
export function Room() {
  const t = textures()
  const oak = useMemo(() => {
    const m = t.oak.clone()
    m.repeat.set(2.2, 1.6)
    m.needsUpdate = true
    return m
  }, [t.oak])
  const plaster = useMemo(() => {
    const m = t.plaster.clone()
    m.repeat.set(6, 3)
    m.needsUpdate = true
    return m
  }, [t.plaster])
  const frame = '#efe6d9'
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[220, 140]} />
        <meshPhysicalMaterial map={oak} roughness={0.42} clearcoat={0.35} clearcoatRoughness={0.25} />
      </mesh>
      <mesh position={[0, 60, -45]} receiveShadow>
        <planeGeometry args={[320, 160]} />
        <meshStandardMaterial map={plaster} roughness={0.95} />
      </mesh>
      {/* a tall window in the back wall, far out of focus */}
      {[-30, 14].map((x) => (
        <group key={x} position={[x, 34, -44.8]}>
          <mesh>
            <planeGeometry args={[26, 40]} />
            <meshBasicMaterial color={new THREE.Color('#fff4e2').multiplyScalar(1.5)} toneMapped={false} />
          </mesh>
          {[
            [0, 20, 28, 1.6],
            [0, -20, 28, 1.6],
            [-13, 0, 1.6, 41.6],
            [13, 0, 1.6, 41.6],
            [0, 0, 26, 0.9],
            [0, 0, 0.9, 40],
          ].map(([x2, y2, w, h], i) => (
            <mesh key={i} position={[x2, y2, 0.3]} castShadow>
              <boxGeometry args={[w, h, 0.8]} />
              <meshStandardMaterial color={frame} roughness={0.7} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

/** Window bars between the sun and the desk: invisible, but they throw soft stripes of shade. */
function SunGobo({ sun }: { sun: V3 }) {
  const g = useRef<THREE.Group>(null)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), [])
  useLayoutEffect(() => {
    const s = new THREE.Vector3(...sun)
    g.current!.position.copy(s.multiplyScalar(0.5))
    // aim at the middle of its own room (the room may be moved and scaled)
    const centre = g.current!.parent ? g.current!.parent.localToWorld(new THREE.Vector3()) : new THREE.Vector3()
    g.current!.lookAt(centre)
  }, [sun])
  return (
    <group ref={g}>
      <mesh material={mat} position={[4, 0, 0]} castShadow>
        <boxGeometry args={[0.9, 70, 0.5]} />
      </mesh>
      <mesh material={mat} position={[0, 7, 0]} castShadow>
        <boxGeometry args={[70, 0.7, 0.5]} />
      </mesh>
      <mesh material={mat} position={[-17, 0, 0]} castShadow>
        <boxGeometry args={[2.4, 70, 0.5]} />
      </mesh>
    </group>
  )
}


/**
 * The room and its light, movable and scalable so it can sit under any set of equipment: `scale` turns
 * the room's centimetres into the scene's units, `at` is where the desk's centre is, and `extent` is
 * how far (in scene units) the sun's shadows must reach.
 */
export function DeskRoom({ scale = 1, at = [0, 0, 0], extent = 26, sun = [-26, 42, 32] }: { scale?: number; at?: V3; extent?: number; sun?: V3 }) {
  const light = useRef<THREE.DirectionalLight>(null)
  const target = useRef<THREE.Object3D>(null)
  useLayoutEffect(() => {
    if (light.current && target.current) light.current.target = target.current
  }, [])
  return (
    <group position={at} scale={scale}>
      <object3D ref={target} />
      <hemisphereLight args={['#fff1df', '#a58463', 0.75]} />
      <directionalLight
        ref={light}
        position={sun}
        intensity={3.4}
        color="#ffe0b8"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.02 * scale}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-camera-near={0.01}
        shadow-camera-far={extent * 8}
      />
      <SunGobo sun={sun} />
      <Room />
    </group>
  )
}

export function Studio({ extent = 26, sun = [-26, 42, 32], children }: { extent?: number; sun?: V3; children?: ReactNode }) {
  return (
    <group>
      <DeskRoom extent={extent} sun={sun} />
      {children}
    </group>
  )
}

/** Reflections for metal and glass: a warm room with a big window and two soft panels. */
export function StudioReflections() {
  return (
    <Environment resolution={256} frames={1} environmentIntensity={0.85}>
      <color attach="background" args={['#b59c80']} />
      <Lightformer form="rect" intensity={6} color="#fff1dc" position={[-6, 4, -7]} rotation-y={Math.PI / 5} scale={[7, 9, 1]} />
      <Lightformer form="rect" intensity={3} color="#ffffff" position={[0, 9, 0]} rotation-x={Math.PI / 2} scale={[12, 6, 1]} />
      <Lightformer form="rect" intensity={1.6} color="#ffe6c4" position={[8, 2, 4]} rotation-y={-Math.PI / 2.5} scale={[5, 6, 1]} />
      <Lightformer form="ring" intensity={2.5} color="#ffffff" position={[3, 3, 8]} scale={2} />
      <mesh position-y={-3} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[40, 40]} />
        <meshBasicMaterial color="#8a6a4a" />
      </mesh>
    </Environment>
  )
}

/** The wall colour, for a canvas background behind everything. */
export const ROOM_BACKGROUND = '#e6d8c6'

/** Small labels pinned to parts; `show` lists the ones visible right now. */
export function Tags({ tags, show }: { tags: Record<string, { at: V3; text: string }>; show: string[] }) {
  return (
    <>
      {Object.entries(tags).map(([id, t]) => (
        <Tag key={id} at={t.at} text={t.text} on={show.includes(id)} />
      ))}
    </>
  )
}

/**
 * One label: a plain element over the canvas, placed by projecting its 3D point each frame. (Drei's
 * <Html> made a separate React root per label, whose teardown raced the canvas's on every shot change.)
 */
function Tag({ at, text, on }: { at: V3; text: string; on: boolean }) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  // an outer box that follows the part, and the styled label inside (its own rise-in animation untouched)
  const { el, tag } = useMemo(() => {
    const box = document.createElement('div')
    Object.assign(box.style, { position: 'absolute', left: '0', top: '0', zIndex: '5', pointerEvents: 'none' })
    const span = document.createElement('span')
    span.className = 'short-tag'
    box.appendChild(span)
    return { el: box, tag: span }
  }, [])
  const p = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => {
    gl.domElement.parentElement?.appendChild(el)
    return () => el.remove() // safe even if the canvas's container has already gone
  }, [gl, el])
  useEffect(() => {
    tag.textContent = text
    tag.classList.toggle('on', on)
  }, [tag, text, on])
  useFrame(() => {
    p.set(at[0], at[1], at[2]).project(camera)
    el.style.visibility = p.z > 1 ? 'hidden' : 'visible'
    el.style.transform = `translate(${((p.x + 1) / 2) * size.width}px, ${((1 - p.y) / 2) * size.height}px) translate(-50%, -50%)`
  })
  return null
}

/** A glowing additive material for light, current, fields and trails (bloom picks it up). */
export const glowMat = (color: string, k = 2.5, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: false, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })

/** A glowing arrow that grows in when `live[show]` turns on. `get` returns its ends every frame. */
export function GlowArrow({ get, live, show, color = '#9fe2ff', r = 0.22, head = 1.3 }: { get: () => [THREE.Vector3, THREE.Vector3]; live: Record<string, number>; show: string; color?: string; r?: number; head?: number }) {
  const shaft = useRef<THREE.Mesh>(null)
  const tip = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => glowMat(color, 2.4, 0), [color])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  useFrame(() => {
    const k = live[show] ?? 0
    mat.opacity = Math.min(1, k * 1.4)
    const [a, b0] = get()
    const b = a.clone().lerp(b0, THREE.MathUtils.smoothstep(k, 0, 1))
    const dir = b.clone().sub(a)
    const len = dir.length()
    const vis = k > 0.01 && len > 0.05
    if (!shaft.current || !tip.current) return
    shaft.current.visible = tip.current.visible = vis
    if (!vis) return
    const n = dir.clone().normalize()
    const h = Math.min(head, len * 0.5)
    const q = new THREE.Quaternion().setFromUnitVectors(up, n)
    shaft.current.quaternion.copy(q)
    shaft.current.position.copy(a).addScaledVector(n, (len - h) / 2)
    shaft.current.scale.set(1, len - h, 1)
    tip.current.quaternion.copy(q)
    tip.current.position.copy(a).addScaledVector(n, len - h / 2)
    tip.current.scale.set(1, h, 1)
  })
  return (
    <>
      <mesh ref={shaft} material={mat}>
        <cylinderGeometry args={[r, r, 1, 12]} />
      </mesh>
      <mesh ref={tip} material={mat}>
        <coneGeometry args={[r * 2.8, 1, 18]} />
      </mesh>
    </>
  )
}
