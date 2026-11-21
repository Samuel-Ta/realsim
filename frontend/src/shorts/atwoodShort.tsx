// Short: two weights over a pulley (an Atwood machine). 300 g against 200 g. Weights: 2.94 N and
// 1.96 N. Only the difference, 0.98 N, drives the motion, and it must move both, 0.5 kg in all, so
// a = (m1 − m2)g/(m1 + m2) = g/5 ≈ 1.96 m/s². The rope pulls up on both sides with the same tension,
// T = 2·m1·m2·g/(m1 + m2) ≈ 2.35 N. The pulley turns on ball bearings, so friction barely matters.
// Equal weights: no net pull, nothing moves. Motion slowed 4×. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { CutPart, materials, ring, type CutState, type P } from './cutaway'
import { GlowArrow, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const SLOW = 4
const PY = 60 // pulley centre
const PR = 4 // pulley radius (rope groove)
const Z = 0
const Y0 = 30 // where both weights start (their tops)
const FLOOR = 4 // the heavy weight stops here
const A = (981 * (300 - 200)) / (300 + 200) / (SLOW * SLOW)
const N_PER_CM = 1 / 3 // arrow scale: 3 cm per newton

function useMotion(live: CutState) {
  const t0 = useRef<number | null>(null)
  return (t: number) => {
    const go = (live.go ?? 0) > 0.5 && (live.equal ?? 0) < 0.5
    if (go && t0.current === null) t0.current = t
    if (!go) t0.current = null
    if (t0.current === null) return 0
    const dt = t - t0.current
    return Math.min(Y0 - FLOOR - 6, 0.5 * A * dt * dt)
  }
}

function Weights({ heavy, n, at }: { heavy: boolean; n: number; at: MutableRefObject<number> }) {
  const m = materials()
  const g = useRef<THREE.Group>(null)
  useFrame(() => {
    if (g.current) g.current.position.y = at.current
  })
  return (
    <group ref={g} position={[heavy ? -PR : PR, Y0, Z]}>
      <mesh position={[0, -0.8, 0]} material={m.steel} castShadow>
        <torusGeometry args={[0.5, 0.1, 8, 20]} />
      </mesh>
      <mesh position={[0, -2.6, 0]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.18, 0.18, 3.4, 10]} />
      </mesh>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[0, -4.4 - i * 1.25, 0]} material={m.brass} castShadow receiveShadow>
          <cylinderGeometry args={[1.9, 1.9, 1.15, 40]} />
        </mesh>
      ))}
    </group>
  )
}

function Pulley({ live, turn }: { live: CutState; turn: MutableRefObject<number> }) {
  const m = materials()
  const wheel = useRef<THREE.Group>(null)
  const cover = useRef<THREE.Mesh>(null)
  const coverMat = useMemo(() => {
    const c = m.steel.clone()
    c.transparent = true
    return c
  }, [m.steel])
  useFrame(() => {
    if (wheel.current) wheel.current.rotation.z = turn.current
    const k = live.cutPulley ?? 0
    coverMat.opacity = (1 - k) ** 1.5
    if (cover.current) {
      cover.current.visible = k < 0.99
      cover.current.position.z = 0.66 + k * 4
    }
  })
  // the wheel seen from the front: a lathe about z, so turn the cut part to face the camera
  const rim: P[] = [
    [1.7, -0.6],
    [PR + 0.5, -0.6],
    [PR + 0.5, -0.35],
    [PR, -0.12],
    [PR, 0.12],
    [PR + 0.5, 0.35],
    [PR + 0.5, 0.6],
    [1.7, 0.6],
  ]
  return (
    <group position={[0, PY, Z]}>
      <group ref={wheel}>
        <group rotation-x={Math.PI / 2}>
          <CutPart poly={rim} mat={m.brass} />
          <CutPart poly={ring(0.65, 0.95, -0.45, 0.45)} mat={m.steel} />
          <CutPart poly={ring(1.45, 1.7, -0.45, 0.45)} mat={m.steel} />
        </group>
        {/* ball bearings between the inner and outer race */}
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2
          return (
            <mesh key={i} position={[Math.cos(a) * 1.2, Math.sin(a) * 1.2, 0]} material={m.steel}>
              <sphereGeometry args={[0.24, 16, 12]} />
            </mesh>
          )
        })}
      </group>
      <mesh rotation-x={Math.PI / 2} position-z={-0.4} material={m.steel}>
        <cylinderGeometry args={[0.62, 0.62, 1.8, 20]} />
      </mesh>
      {/* the front cover: it comes off to show the bearings */}
      <mesh ref={cover} position={[0, 0, 0.66]} rotation-x={Math.PI / 2} material={coverMat}>
        <cylinderGeometry args={[1.75, 1.75, 0.18, 48]} />
      </mesh>
      {/* the fork that holds it */}
      {/* held from behind only, so nothing hides the bearings */}
      <mesh position={[0, 2.6, -1.15]} material={m.slate} castShadow>
        <boxGeometry args={[1.6, 6.4, 0.3]} />
      </mesh>
    </group>
  )
}

function Stand() {
  const m = materials()
  return (
    <group>
      <mesh position={[0, 0.6, -6]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[22, 1.2, 12]} />
      </mesh>
      <mesh position={[0, 34, -6]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.8, 0.8, 67, 24]} />
      </mesh>
      <mesh position={[0, PY + 4.2, -3.6]} rotation-x={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[0.6, 0.6, 6.4, 16]} />
      </mesh>
      <mesh position={[-PR, FLOOR - 0.2, Z]} material={m.rubber} receiveShadow>
        <cylinderGeometry args={[3, 3, 0.4, 32]} />
      </mesh>
    </group>
  )
}

function Rope({ y1, y2 }: { y1: MutableRefObject<number>; y2: MutableRefObject<number> }) {
  const a = useRef<THREE.Mesh>(null)
  const b = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e9dfc9', roughness: 0.85 }), [])
  useFrame(() => {
    for (const [m, y, x] of [
      [a.current, y1.current, -PR],
      [b.current, y2.current, PR],
    ] as const) {
      if (!m) continue
      const len = PY - y
      m.position.set(x, y + len / 2, Z)
      m.scale.y = len
    }
  })
  return (
    <>
      <mesh ref={a} material={mat}>
        <cylinderGeometry args={[0.1, 0.1, 1, 8]} />
      </mesh>
      <mesh ref={b} material={mat}>
        <cylinderGeometry args={[0.1, 0.1, 1, 8]} />
      </mesh>
      <mesh position={[0, PY, Z]} material={mat}>
        <torusGeometry args={[PR, 0.1, 8, 48, Math.PI]} />
      </mesh>
    </>
  )
}

const discsFor = (kg: number) => Math.max(1, Math.min(10, Math.round(kg * 1.2)))

/** The live lab: the engine's masses and acceleration, run over and over (travel drawn as 18 cm). */
function LiveAtwood({ live }: { live: CutState }) {
  const yA = useRef(Y0)
  const yB = useRef(Y0)
  const turn = useRef(0)
  const t0 = useRef(0)
  const nA = discsFor(live.m1 ?? 4)
  const nB = discsFor(live.m2 ?? 6)
  useFrame(({ clock }) => {
    const a = ((live.a ?? 0) * 100) / (SLOW * SLOW) // cm/s², slowed 4×
    const dir = (live.m2 ?? 0) > (live.m1 ?? 0) ? 1 : -1 // +1: the right-hand weight goes down
    const travel = 18
    const tEnd = a > 0 ? Math.sqrt((2 * travel) / a) : Infinity
    let dt = clock.elapsedTime - t0.current
    if (dt > tEnd + 1.4) {
      t0.current = clock.elapsedTime
      dt = 0
    }
    const d = a > 0 ? Math.min(travel, 0.5 * a * dt * dt) : 0
    yA.current = Y0 + dir * d
    yB.current = Y0 - dir * d
    turn.current = (dir * d) / PR
  })
  return (
    <Studio extent={44} sun={[-30, 70, 44]}>
      <Stand />
      <Pulley live={live} turn={turn} />
      <Rope y1={yA} y2={yB} />
      <Weights heavy n={nA} at={yA} />
      <Weights heavy={false} n={nB} at={yB} />
    </Studio>
  )
}

function Scene({ live }: { live: CutState }) {
  if (live.liveMode) return <LiveAtwood live={live} />
  return <StoryScene live={live} />
}

function StoryScene({ live }: { live: CutState }) {
  const fall = useMotion(live)
  const yA = useRef(Y0)
  const yB = useRef(Y0)
  const turn = useRef(0)
  useFrame(({ clock }) => {
    const d = fall(clock.elapsedTime)
    yA.current = Y0 - d
    yB.current = Y0 + d
    turn.current = d / PR
  })
  const v = (x: number, y: number) => new THREE.Vector3(x, y, Z + 2.4)
  const midA = () => yA.current - 6
  const midB = () => yB.current - (live.equal ?? 0) * 0.6 - 5.4
  const wA = 0.3 * 9.81
  const wB = ((live.equal ?? 0) > 0.5 ? 0.3 : 0.2) * 9.81
  const T = (2 * 0.3 * 0.2 * 9.81) / 0.5
  return (
    <Studio extent={44} sun={[-30, 70, 44]}>
      <Stand />
      <Pulley live={live} turn={turn} />
      <Rope y1={yA} y2={yB} />
      <Weights heavy n={3} at={yA} />
      <WeightsB live={live} at={yB} />
      <GlowArrow live={live} show="weights" color="#ffb36b" get={() => [v(-PR, midA()), v(-PR, midA() - wA / N_PER_CM)]} />
      <GlowArrow live={live} show="weights" color="#ffb36b" get={() => [v(PR, midB()), v(PR, midB() - wB / N_PER_CM)]} />
      <GlowArrow live={live} show="tension" color="#9fe2ff" get={() => [v(-PR, yA.current - 1), v(-PR, yA.current - 1 + T / N_PER_CM)]} />
      <GlowArrow live={live} show="tension" color="#9fe2ff" get={() => [v(PR, yB.current - 1), v(PR, yB.current - 1 + T / N_PER_CM)]} />
    </Studio>
  )
}

function WeightsB({ live, at }: { live: CutState; at: MutableRefObject<number> }) {
  // two discs, or three once the weights are made equal
  const g = useRef<THREE.Group>(null)
  useFrame(() => {
    if (g.current) g.current.visible = (live.equal ?? 0) > 0.5
  })
  const m = materials()
  const extra = useRef<THREE.Group>(null)
  useFrame(() => {
    if (extra.current) extra.current.position.y = at.current
  })
  return (
    <>
      <Weights heavy={false} n={2} at={at} />
      <group ref={extra} position={[PR, Y0, Z]}>
        <group ref={g}>
          <mesh position={[0, -4.4 - 2 * 1.25, 0]} material={m.brass} castShadow>
            <cylinderGeometry args={[1.9, 1.9, 1.15, 40]} />
          </mesh>
        </group>
      </group>
    </>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  a: { at: [-PR - 4.4, Y0 - 6, Z + 1], text: 'Heavier' },
  b: { at: [PR + 4.4, Y0 - 5, Z + 1], text: 'Lighter' },
  w: { at: [-PR - 5, Y0 - 12, Z + 2], text: 'Bigger pull' },
  w2: { at: [PR + 5, Y0 - 10, Z + 2], text: 'Smaller pull' },
  t: { at: [0, Y0 + 7, Z + 2], text: 'The same pull on both sides' },
  bearing: { at: [0, PY - 2.4, Z + 1], text: 'Ball bearings' },
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]

export const atwoodShort: ShortDef = {
  id: 'pulley',
  title: 'Two weights, one pulley',
  lab: 'engine:atwood',
  tryLabel: 'Change the masses yourself',
  initial: { go: 0, weights: 0, tension: 0, cutPulley: 0, equal: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [6, 40, 112], look: [0, 34, 0], fov: 30 },
    // stacks grow with the masses; the acceleration is the engine's
    map: (p, r) => ({ m1: Number(p.m1 ?? 4), m2: Number(p.m2 ?? 6), a: r.a ?? 0 }),
  },
  toby: { h: 28, at: [17, 0, 7], lookAt: [0, 30, 0] },
  shots: [
    { say: 'Two weights over a pulley. One is heavier. How fast does it fall?', cam: [C(6, 40, 112), C(4, 38, 102)], look: C(0, 34, 0), fov: 30, focus: 80, toby: true },
    { say: 'A heavier weight on one side, a lighter one on the other.', cam: [C(2, 28, 34), C(1, 27, 30)], look: C(0, 25, 0), fov: 30, focus: 20, tags: ['a', 'b'] },
    { say: "You'd think it would just drop, like anything else.", cam: [C(-16, 30, 46), C(-13, 29, 42)], look: C(-2, 26, 0), fov: 30, focus: 30, toby: true },
    { say: 'Let go. Here it is, in slow motion.', cam: [C(8, 30, 66), C(6, 29, 60)], look: C(0, 28, 0), fov: 30, focus: 40, cue: { at: 0.45, set: { go: 1 } } },
    { say: 'It speeds up, but far more gently than if you just dropped it.', cam: [C(-10, 15, 36), C(-9, 13, 32)], look: C(-PR, 9, 0), fov: 30, focus: 20 },
    { say: 'Gravity pulls down on both sides, a little harder on the heavy one.', cam: [C(2, 30, 40), C(1, 29, 36)], look: C(0, 26, 0), fov: 30, focus: 24, set: { go: 0 }, cue: { at: 0.15, set: { weights: 1 } }, tags: ['w', 'w2'] },
    { say: 'Only the difference between those pulls drives the motion, and it has to move both weights.', cam: [C(-10, 28, 44), C(-8, 27, 40)], look: C(0, 25, 0), fov: 30, focus: 30, tags: ['w', 'w2'] },
    { say: 'So the closer the two weights are, the more slowly it gets going.', cam: [C(10, 26, 50), C(8, 25, 46)], look: C(0, 24, 0), fov: 30, focus: 30, set: { weights: 0 } },
    { say: 'The rope pulls up on both sides with the same force.', cam: [C(0, 36, 40), C(0, 35, 36)], look: C(0, 32, 0), fov: 30, focus: 24, cue: { at: 0.15, set: { tension: 1 } }, tags: ['t'] },
    { say: 'And the pulley? Take the cover off: ball bearings, so it turns almost without friction.', cam: [C(3, PY + 2, 16), C(2, PY + 1.5, 13)], look: C(0, PY, 0), fov: 28, focus: 5, set: { tension: 0 }, cue: { at: 0.3, set: { cutPulley: 1 } }, tags: ['bearing'] },
    { say: 'Make the weights equal, and nothing moves at all.', cam: [C(-6, 32, 64), C(-4, 31, 58)], look: C(0, 30, 0), fov: 30, focus: 40, set: { cutPulley: 0, equal: 1, go: 1 } },
    { say: 'Change the masses yourself in the lab.', cam: [C(4, 38, 102), C(6, 40, 112)], look: C(0, 34, 0), fov: 30, focus: 80, toby: true },
  ],
}
