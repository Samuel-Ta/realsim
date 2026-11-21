// Short: why a block suddenly slides. A wooden block on an oak ramp that tilts from 15° upwards.
// Gravity pulls straight down; split along the ramp it is mg·sinθ downhill and mg·cosθ into the
// surface. Friction comes from tiny bumps catching on each other; the most it can give is μs·N.
// Here μs = 0.47, so the block holds until tanθ > μs, at about 25°, then slides (sliding friction is
// weaker, μk = 0.35). Arrow lengths are drawn to scale with the forces. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { materials, type CutState } from './cutaway'
import { GlowArrow, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const HINGE = new THREE.Vector3(-22, 1.6, 0)
const RAMP = 50
const THICK = 1.4
const MU_S = 0.47
const MU_K = 0.35
const BLOCK: [number, number, number] = [6, 4, 5]
const S0 = 34 // where the block sits, measured along the ramp from the hinge
const angleOf = (k: number) => THREE.MathUtils.degToRad(15 + 12 * k)
const SLOW = 2
const ARROW = 9 // length of the weight arrow

interface Pose {
  th: number
  s: number
}

function Ramp({ pose }: { pose: MutableRefObject<Pose> }) {
  const m = materials()
  const g = useRef<THREE.Group>(null)
  const prop = useRef<THREE.Mesh>(null)
  useFrame(() => {
    const th = pose.current.th
    if (g.current) g.current.rotation.z = th
    if (prop.current) {
      const x = HINGE.x + 44 * Math.cos(th)
      const h = HINGE.y + 44 * Math.sin(th)
      prop.current.position.set(x, h / 2, 0)
      prop.current.scale.y = h
    }
  })
  return (
    <group>
      <group ref={g} position={HINGE}>
        <mesh position={[RAMP / 2, -THICK / 2, 0]} material={m.oakBlock} castShadow receiveShadow>
          <boxGeometry args={[RAMP, THICK, 14]} />
        </mesh>
        <mesh position={[0, -THICK / 2, 0]} rotation-x={Math.PI / 2} material={m.brass} castShadow>
          <cylinderGeometry args={[0.6, 0.6, 14.4, 16]} />
        </mesh>
      </group>
      <mesh ref={prop} material={m.steel} castShadow>
        <cylinderGeometry args={[0.7, 0.7, 1, 16]} />
      </mesh>
      <mesh position={[HINGE.x + 22, 0.5, 0]} material={m.slate} receiveShadow>
        <boxGeometry args={[56, 1, 18]} />
      </mesh>
      {/* a protractor at the hinge */}
      <mesh position={[HINGE.x, HINGE.y, 7.3]} material={m.brass}>
        <ringGeometry args={[6, 6.3, 48, 1, 0, Math.PI / 4]} />
      </mesh>
    </group>
  )
}

function blockCentre(p: Pose) {
  const along = new THREE.Vector3(Math.cos(p.th), Math.sin(p.th), 0)
  const up = new THREE.Vector3(-Math.sin(p.th), Math.cos(p.th), 0)
  return HINGE.clone().addScaledVector(along, p.s).addScaledVector(up, BLOCK[1] / 2)
}

function Block({ pose }: { pose: MutableRefObject<Pose> }) {
  const g = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#b98a5c', roughness: 0.55, clearcoat: 0.3 }), [])
  useFrame(() => {
    if (!g.current) return
    g.current.position.copy(blockCentre(pose.current))
    g.current.rotation.z = pose.current.th
  })
  return (
    <mesh ref={g} material={mat} castShadow receiveShadow>
      <boxGeometry args={BLOCK} />
    </mesh>
  )
}

/** A close-up of the two surfaces, built off to the side: rough peaks that catch on each other. */
function Macro({ live }: { live: CutState }) {
  const top = useRef<THREE.Mesh>(null)
  const geo = (seed: number, flip: boolean) => {
    let s = seed
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    const shape = new THREE.Shape()
    const W = 30
    const base = flip ? 6 : -6
    shape.moveTo(-W / 2, base)
    for (let i = 0; i <= 60; i++) {
      const x = -W / 2 + (i / 60) * W
      const h = (r() * 1.8 + (i % 2) * 0.9) * (flip ? -1 : 1)
      shape.lineTo(x, h)
    }
    shape.lineTo(W / 2, base)
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: 6, bevelEnabled: false })
  }
  const lower = useMemo(() => geo(3, false), [])
  const upper = useMemo(() => geo(9, true), [])
  useFrame(({ clock }) => {
    if (!top.current) return
    const slip = live.slip ?? 0
    const t = clock.elapsedTime
    top.current.position.x = slip * ((t * 2.2) % 3)
    top.current.position.y = 1.9 + slip * Math.abs(Math.sin(t * 2.2 * Math.PI / 1.5)) * 0.7
  })
  return (
    <group position={[120, 20, 0]}>
      <mesh geometry={lower} position={[0, 0, -3]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#9a6a3e" roughness={0.7} />
      </mesh>
      <mesh ref={top} geometry={upper} position={[0, 1.9, -3]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#d2a576" roughness={0.65} />
      </mesh>
      <pointLight position={[-6, 12, 14]} intensity={180} color="#fff1dc" />
    </group>
  )
}

function Scene({ live }: { live: CutState }) {
  const pose = useRef<Pose>({ th: angleOf(0), s: S0 })
  const slide = useRef<{ t0: number | null; s: number }>({ t0: null, s: S0 })
  useFrame(({ clock }) => {
    const th = angleOf(live.tilt ?? 0)
    const sliding = Math.tan(th) > MU_S
    if (sliding && slide.current.t0 === null) slide.current.t0 = clock.elapsedTime
    if (!sliding) {
      slide.current.t0 = null
      slide.current.s = S0
    }
    let s = S0
    if (slide.current.t0 !== null) {
      const a = (981 * (Math.sin(th) - MU_K * Math.cos(th))) / (SLOW * SLOW)
      const dt = clock.elapsedTime - slide.current.t0
      s = Math.max(BLOCK[0] / 2 + 0.5, S0 - 0.5 * a * dt * dt)
    }
    pose.current = { th, s }
  })
  // forces, drawn from the block's centre
  const c = () => blockCentre(pose.current).add(new THREE.Vector3(0, 0, BLOCK[2] / 2 + 0.6))
  const along = () => new THREE.Vector3(-Math.cos(pose.current.th), -Math.sin(pose.current.th), 0)
  const into = () => new THREE.Vector3(Math.sin(pose.current.th), -Math.cos(pose.current.th), 0)
  const th = () => pose.current.th
  return (
    <Studio extent={36} sun={[-28, 50, 40]}>
      <Ramp pose={pose} />
      <Block pose={pose} />
      <GlowArrow live={live} show="weight" color="#ffb36b" get={() => [c(), c().add(new THREE.Vector3(0, -ARROW, 0))]} />
      <GlowArrow live={live} show="parts" color="#9fe2ff" get={() => [c(), c().addScaledVector(along(), ARROW * Math.sin(th()))]} />
      <GlowArrow live={live} show="parts" color="#c6a2ff" get={() => [c(), c().addScaledVector(into(), ARROW * Math.cos(th()))]} />
      <GlowArrow live={live} show="friction" color="#9effb0" get={() => [c(), c().addScaledVector(along(), -Math.min(ARROW * Math.sin(th()), ARROW * MU_S * Math.cos(th())))]} />
      <Macro live={live} />
    </Studio>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  weight: { at: [12.5, 4.5, 4], text: 'Gravity' },
  down: { at: [5.5, 11, 4], text: 'Down the slope' },
  into: { at: [14.5, 6.5, 4], text: 'Into the ramp' },
  bumps: { at: [120, 27, 3], text: 'Tiny bumps catch on each other' },
  grip: { at: [15, 15, 4], text: 'Friction' },
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]
const BC: V3 = [10, 11, 0]

export const inclineShort: ShortDef = {
  id: 'ramp',
  title: 'Why a block suddenly slides',
  lab: 'incline',
  tryLabel: 'Find the angle yourself',
  initial: { tilt: 0, weight: 0, parts: 0, friction: 0, slip: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  toby: { h: 24, at: [-32, 0, 10], lookAt: [4, 10, 0] },
  shots: [
    { say: 'Why does a block sit still on a ramp, and then suddenly slide?', cam: [C(2, 24, 66), C(0, 21, 58)], look: C(0, 9, 0), fov: 30, focus: 50, toby: true },
    { say: 'Gravity pulls it straight down.', cam: [C(14, 16, 30), C(13, 15, 27)], look: BC, fov: 30, focus: 14, cue: { at: 0.2, set: { weight: 1 } }, tags: ['weight'] },
    { say: 'Part of that pull runs down the slope. Part presses it into the ramp.', cam: [C(12, 15, 34), C(11, 14, 31)], look: BC, fov: 30, focus: 16, cue: { at: 0.2, set: { parts: 1 } }, tags: ['down', 'into'] },
    { say: 'So what holds it back? Zoom right in.', cam: [C(10, 12, 18), C(10, 11.5, 14)], look: C(10, 9.5, 0), fov: 28, focus: 6 },
    { say: 'Even smooth wood is rough up close. The bumps catch on each other.', cam: [C(122, 24, 26), C(121, 23, 22)], look: C(120, 21, 0), fov: 30, focus: 10, tags: ['bumps'] },
    { say: 'That grip is friction. The harder the block presses in, the stronger it grips.', cam: [C(14, 15, 32), C(13, 14, 29)], look: BC, fov: 30, focus: 16, cue: { at: 0.2, set: { friction: 1 } }, tags: ['grip'] },
    { say: 'Now tilt the ramp higher.', cam: [C(-6, 20, 54), C(-4, 19, 50)], look: C(2, 11, 0), fov: 30, focus: 40, cue: { at: 0.25, set: { tilt: 0.6 } } },
    { say: 'More of the pull runs downhill, and less presses in, so the grip gets weaker.', cam: [C(14, 18, 32), C(13, 17, 29)], look: C(9, 13, 0), fov: 30, focus: 16 },
    { say: 'Tilt it far enough, and the grip gives way. It slides.', cam: [C(-2, 22, 60), C(0, 21, 56)], look: C(0, 10, 0), fov: 30, focus: 40, cue: { at: 0.4, set: { tilt: 1 } } },
    { say: 'The bumps can no longer hold on. They ride over each other.', cam: [C(122, 24, 26), C(121, 23, 22)], look: C(120, 21, 0), fov: 30, focus: 10, cue: { at: 0.1, set: { slip: 1 } }, tags: ['bumps'] },
    { say: 'Find the angle for yourself in the lab.', cam: [C(0, 21, 58), C(2, 24, 66)], look: C(0, 9, 0), fov: 30, focus: 50, set: { slip: 0, weight: 0, parts: 0, friction: 0, tilt: 0 }, toby: true },
  ],
}
