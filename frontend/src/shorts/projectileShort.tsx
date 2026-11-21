// Short: drop one ball, fire another sideways — which lands first? From a crate 31 cm high, one steel
// ball is dropped and an identical one is fired sideways by a spring launcher at 1.8 m/s, at the same
// instant. Both fall the same way: y = h − ½gt², so both land after t = √(2h/g) ≈ 0.25 s. The sideways
// speed only carries the fired ball along (x = vt ≈ 45 cm), bending its path into a parabola. Air
// resistance is ignored. The motion is shown about 12× slowed down. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { basis, CutPart, materials, ring, type CutState } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const G = 981
const SLOW = 12
const TOP = 31 // top of the crate
const R_BALL = 1.2
const H = TOP + R_BALL // ball centre height at the start
const VX = 180
const X0 = -6 // where both balls start
const Z_DROP = 3
const Z_FIRE = -1.5
const T_FALL = Math.sqrt((2 * (H - R_BALL)) / G) // real seconds until they touch the desk
const GHOSTS = 8
const LYING = basis([0, 0, -1], [1, 0, 0])
const EDGE = X0 - 1.5 // the crate's front edge; both balls start just past it, on little ledges

function posAt(t: number, fired: boolean) {
  const tt = Math.min(t, T_FALL)
  return new THREE.Vector3(X0 + (fired ? VX * tt : 0), H - 0.5 * G * tt * tt, fired ? Z_FIRE : Z_DROP)
}

function Crate({ live }: { live: CutState }) {
  const m = materials()
  const ledges = useRef<(THREE.Group | null)[]>([])
  useFrame(() => {
    const open = (live.go ?? 0) > 0.5
    ledges.current.forEach((g) => {
      if (g) g.rotation.z += ((open ? -Math.PI / 2 : 0) - g.rotation.z) * 0.5
    })
  })
  return (
    <group>
      {[Z_DROP, Z_FIRE].map((z, i) => (
        <group key={z} ref={(g) => void (ledges.current[i] = g)} position={[EDGE, TOP - 0.1, z]}>
          <mesh position={[1.6, 0, 0]} material={m.brass} castShadow>
            <boxGeometry args={[3.2, 0.2, 2.4]} />
          </mesh>
        </group>
      ))}
      <mesh position={[EDGE - 10, TOP / 2, 0.5]} material={m.oakBlock} castShadow receiveShadow>
        <boxGeometry args={[20, TOP, 14]} />
      </mesh>
    </group>
  )
}

function Launcher({ live }: { live: CutState }) {
  // a steel tube with a spring and plunger inside; cut open, the spring shows
  const m = materials()
  const spring = useRef<THREE.Mesh>(null)
  const plunger = useRef<THREE.Group>(null)
  const coil = useMemo(() => {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 600; i++) {
      const t = i / 600
      const a = t * Math.PI * 2 * 12
      pts.push(new THREE.Vector3(t, Math.cos(a) * 0.62, Math.sin(a) * 0.62))
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 900, 0.07, 6, false)
  }, [])
  useFrame(() => {
    const fired = (live.go ?? 0) > 0.5
    const len = fired ? 6.2 : 2.6 // compressed, then released
    if (spring.current) spring.current.scale.x = len
    if (plunger.current) plunger.current.position.x = X0 - 7.9 + len
  })
  return (
    <group position={[0, H, Z_FIRE]}>
      <group position={[X0 - 8.2, 0, 0]} quaternion={LYING}>
        <CutPart poly={ring(0.85, 1.05, 0, 7.2)} mat={m.steel} live={live} cut="cutTube" slide={3} />
      </group>
      <mesh ref={spring} geometry={coil} material={m.steel} position={[X0 - 7.9, 0, 0]} />
      <group ref={plunger}>
        <mesh rotation-z={Math.PI / 2} material={m.brass} castShadow>
          <cylinderGeometry args={[0.8, 0.8, 0.5, 24]} />
        </mesh>
      </group>
      <mesh position={[X0 - 4.6, -0.6, 0]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[8, 0.01, 3]} />
      </mesh>
    </group>
  )
}

function Ball({ live, fired }: { live: CutState; fired: boolean }) {
  const ref = useRef<THREE.Mesh>(null)
  const t0 = useRef<number | null>(null)
  useFrame(({ clock }) => {
    const go = (live.go ?? 0) > 0.5
    if (go && t0.current === null) t0.current = clock.elapsedTime
    if (!go) t0.current = null
    // the live lab drops and fires again and again
    if (live.liveMode && t0.current !== null && clock.elapsedTime - t0.current > T_FALL * SLOW + 2) t0.current = clock.elapsedTime
    const t = t0.current === null ? 0 : (clock.elapsedTime - t0.current) / SLOW
    if (ref.current) ref.current.position.copy(posAt(t, fired))
  })
  return (
    <mesh ref={ref} material={materials().steel} castShadow>
      <sphereGeometry args={[R_BALL, 48, 32]} />
    </mesh>
  )
}

function Strobe({ live }: { live: CutState }) {
  // ghost copies at equal moments, with a glowing line joining each pair: always the same height
  const ghost = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#cfd6de', metalness: 0.6, roughness: 0.3, transparent: true, opacity: 0 }), [])
  const line = useMemo(() => glowMat('#9fe2ff', 2.2, 0), [])
  const trail = useMemo(() => glowMat('#ffcf7a', 2.2, 0), [])
  const moments = useMemo(() => Array.from({ length: GHOSTS }, (_, i) => (i / (GHOSTS - 1)) * T_FALL), [])
  const arc = useMemo(() => {
    const pts = Array.from({ length: 60 }, (_, i) => posAt((i / 59) * T_FALL, true))
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.08, 6, false)
  }, [])
  useFrame(() => {
    ghost.opacity = (live.strobe ?? 0) * 0.45
    line.opacity = (live.strobe ?? 0) * 0.8
    trail.opacity = (live.arc ?? 0) * 0.9
  })
  return (
    <group>
      {moments.map((t, i) => {
        const a = posAt(t, false)
        const b = posAt(t, true)
        return (
          <group key={i}>
            <mesh position={a} material={ghost}>
              <sphereGeometry args={[R_BALL, 24, 16]} />
            </mesh>
            <mesh position={b} material={ghost}>
              <sphereGeometry args={[R_BALL, 24, 16]} />
            </mesh>
            <mesh position={a.clone().lerp(b, 0.5)} rotation-z={Math.PI / 2} rotation-y={Math.atan2(b.z - a.z, b.x - a.x)} material={line}>
              <cylinderGeometry args={[0.05, 0.05, a.distanceTo(b), 6, 1, true]} />
            </mesh>
          </group>
        )
      })}
      <mesh geometry={arc} material={trail} />
    </group>
  )
}

const LAND_X = X0 + VX * T_FALL

const TAGS: Record<string, { at: V3; text: string }> = {
  dropped: { at: [X0, H + 2.4, Z_DROP], text: 'Dropped' },
  fired: { at: [X0 + 3, H + 2.4, Z_FIRE], text: 'Fired sideways' },
  same: { at: [X0 + 20, 22, 0.5], text: 'Same height at every moment' },
  parabola: { at: [X0 + 30, 16, Z_FIRE], text: 'A parabola' },
  spring: { at: [X0 - 4.6, H + 2.2, Z_FIRE], text: 'Spring' },
}

function Scene({ live }: { live: CutState }) {
  return (
    <Studio extent={40} sun={[-30, 52, 40]}>
      <Crate live={live} />
      <Launcher live={live} />
      <Ball live={live} fired={false} />
      <Ball live={live} fired />
      <Strobe live={live} />
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]

export const projectileShort: ShortDef = {
  id: 'projectile',
  title: 'Dropped or fired: which lands first?',
  lab: 'engine:projectile',
  tryLabel: 'Launch your own',
  initial: { go: 0, strobe: 0, arc: 0, cutTube: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [14, 34, 78], look: [10, 18, 0], fov: 30 },
    // shown as the explanation's setup (the engine's numbers are in the lab beside it)
    map: () => ({ go: 1, strobe: 1, arc: 1 }),
    // This scene tells the explainer's story; it can't show the engine's own setups (three launches from the ground /
    // networks of several resistors and cells), so the live lab uses the engine's figure, which follows every slider.
    supports: () => false,
  },
  toby: { h: 28, at: [-36, 0, 12], lookAt: [6, 16, 0] },
  shots: [
    { say: 'Drop one ball, and fire another sideways at the same moment. Which lands first?', cam: [C(14, 34, 78), C(12, 31, 70)], look: C(10, 18, 0), fov: 30, focus: 60, tags: ['dropped', 'fired'], toby: true },
    { say: 'The launcher is just a spring, squeezed tight.', cam: [C(X0 - 2, H + 4, 14), C(X0 - 3, H + 3, 11)], look: C(X0 - 5, H, Z_FIRE), fov: 28, focus: 5, cue: { at: 0.3, set: { cutTube: 1 } }, tags: ['spring'] },
    { say: "You'd think the fast one stays up longer.", cam: [C(-24, 28, 50), C(-20, 27, 46)], look: C(X0 + 6, 22, 0), fov: 30, focus: 30, set: { cutTube: 0 }, toby: true },
    { say: 'Watch, in slow motion.', cam: [C(16, 24, 74), C(14, 22, 68)], look: C(12, 16, 0), fov: 30, focus: 50, cue: { at: 0.5, set: { go: 1 } } },
    { say: 'They hit the desk together.', cam: [C(X0 + 12, 4, 22), C(X0 + 13, 3.5, 19)], look: C(X0 + 16, 1.2, 0), fov: 30, focus: 18 },
    { say: 'Freeze every moment side by side. They are always at the same height.', cam: [C(12, 22, 64), C(12, 21, 58)], look: C(12, 16, 0), fov: 30, focus: 50, cue: { at: 0.15, set: { strobe: 1 } }, tags: ['same'] },
    { say: 'Gravity pulls both down in exactly the same way.', cam: [C(-4, 20, 44), C(-2, 19, 40)], look: C(4, 18, 0), fov: 30, focus: 30 },
    { say: 'The sideways speed just carries one along. It does not change how fast it falls.', cam: [C(LAND_X - 4, 14, 34), C(LAND_X - 6, 13, 30)], look: C(X0 + 26, 12, 0), fov: 30, focus: 24 },
    { say: 'So its path bends into a perfect curve: a parabola.', cam: [C(16, 26, 70), C(14, 24, 64)], look: C(14, 16, 0), fov: 30, focus: 50, cue: { at: 0.2, set: { arc: 1 } }, tags: ['parabola'] },
    { say: 'Launch your own in the lab.', cam: [C(12, 31, 70), C(14, 34, 78)], look: C(10, 18, 0), fov: 30, focus: 60, toby: true },
  ],
}
