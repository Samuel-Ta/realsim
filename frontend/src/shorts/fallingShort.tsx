// Short: the coin and the feather. A sealed glass tube with a brass coin and a feather inside, on a
// stand, with a vacuum pump. With air, the coin wins easily: the feather is light and wide, so air
// resistance soon balances its weight and it drifts down slowly. Pump the air out and flip the tube:
// now both fall side by side, gaining about 9.8 m/s of speed every second. Astronaut David Scott did
// the same with a hammer and a feather on the Moon (Apollo 15, 1971). Motion slowed 8×. Units: cm.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { CutPart, materials, ring, type CutState } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const SLOW = 8
const G = 981 / (SLOW * SLOW)
const CY = 26 // centre of the tube
const HALF = 22
const R_IN = 3.4
const TOP_Y = CY + HALF - 3.2
const BOT_Y = CY - HALF + 1.8
const V_FEATHER = 55 / SLOW // the feather's steady drift speed in air, slowed

function Tube({ live }: { live: CutState }) {
  const m = materials()
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#eef8f6', roughness: 0.03, transparent: true, opacity: 0.22, clearcoat: 1, envMapIntensity: 2.6, side: THREE.DoubleSide, depthWrite: false }), [])
  const g = useRef<THREE.Group>(null)
  useFrame(() => {
    if (g.current) g.current.rotation.z = (live.flip ?? 0) * Math.PI
  })
  return (
    <group ref={g} position={[0, CY, 0]}>
      <group rotation-y={Math.PI / 2}>
        <CutPart poly={ring(R_IN, R_IN + 0.3, -HALF, HALF)} mat={glass} live={live} cut="cutGlass" slide={8} cast={false} round={0.05} />
        <CutPart poly={ring(0, R_IN + 0.8, -HALF - 1.4, -HALF + 0.2)} mat={m.brass} live={live} cut="cutGlass" slide={8} />
        <CutPart poly={ring(0, R_IN + 0.8, HALF - 0.2, HALF + 1.4)} mat={m.brass} live={live} cut="cutGlass" slide={8} />
      </group>
      {/* the valve on the side, in the middle, so the tube looks the same either way up */}
      <mesh position={[R_IN + 1.2, 0, 0]} rotation-z={Math.PI / 2} material={m.brass} castShadow>
        <cylinderGeometry args={[0.55, 0.55, 1.8, 20]} />
      </mesh>
    </group>
  )
}

function Stand() {
  const m = materials()
  return (
    <group>
      <mesh position={[0, 0.6, -6]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[14, 1.2, 10]} />
      </mesh>
      <mesh position={[0, CY, -6]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.7, 0.7, 2 * CY - 2, 24]} />
      </mesh>
      {/* a dark board behind the tube, so the glass, coin and feather stand out */}
      <mesh position={[0, CY, -7.2]} castShadow receiveShadow>
        <boxGeometry args={[18, 2 * CY - 2, 0.8]} />
        <meshPhysicalMaterial color="#2c2f34" roughness={0.55} clearcoat={0.3} />
      </mesh>
      <mesh position={[0, CY, -3]} rotation-x={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[0.5, 0.5, 6, 16]} />
      </mesh>
    </group>
  )
}

function Pump({ live }: { live: CutState }) {
  const m = materials()
  const needle = useRef<THREE.Group>(null)
  useFrame(() => {
    if (needle.current) needle.current.rotation.z = 1.1 - (1 - (live.air ?? 1)) * 2.2
  })
  const hose = useMemo(() => {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(R_IN + 2.1, CY, 0), new THREE.Vector3(9, CY - 4, 1), new THREE.Vector3(13, 6, 2), new THREE.Vector3(15, 4.2, 2)])
    return new THREE.TubeGeometry(c, 80, 0.45, 10, false)
  }, [])
  return (
    <group>
      <mesh geometry={hose} castShadow>
        <meshPhysicalMaterial color="#2b2b2c" roughness={0.6} />
      </mesh>
      <mesh position={[17, 3, 2]} castShadow receiveShadow>
        <boxGeometry args={[7, 6, 6]} />
        <meshPhysicalMaterial color="#2a3a4c" roughness={0.35} clearcoat={0.4} />
      </mesh>
      <group position={[17, 3.4, 5.02]}>
        <mesh>
          <circleGeometry args={[1.8, 40]} />
          <meshStandardMaterial color="#f4f1ea" />
        </mesh>
        <mesh position={[0, 0, -0.01]}>
          <ringGeometry args={[1.8, 2.05, 40]} />
          <meshStandardMaterial color="#c9cdd2" metalness={1} roughness={0.3} />
        </mesh>
        <group ref={needle} position={[0, 0, 0.02]}>
          <mesh position={[0, 0.7, 0]}>
            <boxGeometry args={[0.1, 1.4, 0.02]} />
            <meshStandardMaterial color="#c8382c" />
          </mesh>
        </group>
      </group>
      {void m}
    </group>
  )
}

const featherShape = (() => {
  const s = new THREE.Shape()
  s.moveTo(0, -2.4)
  s.bezierCurveTo(0.9, -1.4, 1.1, 1.2, 0.15, 2.6)
  s.bezierCurveTo(-0.6, 1.6, -0.9, -1.2, 0, -2.4)
  return new THREE.ShapeGeometry(s, 24)
})()

function Fallers({ live }: { live: CutState }) {
  const coin = useRef<THREE.Group>(null)
  const feather = useRef<THREE.Group>(null)
  const st = useRef({ phase: 0, t0: 0, coinY: TOP_Y, featherY: TOP_Y, flipFrom: [TOP_Y, TOP_Y] as [number, number] })
  const fmat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#f6f2ea', roughness: 0.85, sheen: 1, sheenColor: new THREE.Color('#ffffff'), side: THREE.DoubleSide }), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const s = st.current
    const drop1 = (live.drop1 ?? 0) > 0.5
    const drop2 = (live.drop2 ?? 0) > 0.5
    const flip = live.flip ?? 0
    let cy = TOP_Y
    let fy = TOP_Y
    let sway = 0
    if (!drop1) {
      s.phase = 0
    } else if (flip < 0.01 && !drop2) {
      if (s.phase === 0) {
        s.phase = 1
        s.t0 = t
      }
      const dt = t - s.t0
      cy = Math.max(BOT_Y, TOP_Y - 0.5 * G * dt * dt)
      fy = Math.max(BOT_Y + 0.3, TOP_Y - V_FEATHER * Math.max(0, dt - 0.3))
      sway = Math.sin(dt * 3.1) * 1.3
      s.coinY = cy
      s.featherY = fy
    } else if (!drop2) {
      // the tube turns over, carrying both with it
      if (s.phase === 1) {
        s.phase = 2
        s.flipFrom = [s.coinY, s.featherY]
      }
      const a = flip * Math.PI
      const rot = (y: number) => CY - (y - CY) * Math.cos(a)
      cy = rot(s.flipFrom[0])
      fy = rot(s.flipFrom[1])
      s.coinY = cy
      s.featherY = fy
    } else {
      if (s.phase !== 3) {
        s.phase = 3
        s.t0 = t
        s.flipFrom = [s.coinY, s.featherY]
      }
      const dt = t - s.t0
      cy = Math.max(BOT_Y, s.flipFrom[0] - 0.5 * G * dt * dt)
      fy = Math.max(BOT_Y + 0.3, s.flipFrom[1] - 0.5 * G * dt * dt)
    }
    const flipX = (x: number) => (flip > 0.01 && flip < 0.99 ? x * Math.cos(flip * Math.PI) : flip >= 0.99 ? -x : x)
    if (coin.current) coin.current.position.set(flipX(-1.3), cy, 0)
    if (feather.current) {
      feather.current.position.set(flipX(1.3) + sway * 0.6, fy, 0)
      feather.current.rotation.set(0.3, 0, 0.5 + sway * 0.25)
    }
  })
  return (
    <>
      <group ref={coin}>
        <mesh rotation-x={Math.PI / 2} material={materials().brass} castShadow>
          <cylinderGeometry args={[1.25, 1.25, 0.22, 48]} />
        </mesh>
      </group>
      <group ref={feather} scale={1.35}>
        <mesh geometry={featherShape} material={fmat} castShadow />
        <mesh position={[0, 0, 0.01]}>
          <boxGeometry args={[0.07, 5, 0.04]} />
          <meshStandardMaterial color="#e2dccf" />
        </mesh>
      </group>
    </>
  )
}

function Air({ live }: { live: CutState }) {
  const N = 260
  const ref = useRef<THREE.InstancedMesh>(null)
  const mat = useMemo(() => glowMat('#9fd8ff', 2, 0), [])
  const pts = useMemo(() => {
    let s = 5
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    return Array.from({ length: N }, () => ({ p: new THREE.Vector3((r() * 2 - 1) * (R_IN - 0.4), CY + (r() * 2 - 1) * (HALF - 1), (r() * 2 - 1) * (R_IN - 0.4)), ph: r() * 9 }))
  }, [])
  const tmp = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }) => {
    const k = (live.showAir ?? 0) * (live.air ?? 1)
    mat.opacity = k
    const m = ref.current
    if (!m) return
    m.visible = k > 0.01
    const t = clock.elapsedTime
    pts.forEach((q, i) => {
      // leaving through the valve as the air is pumped out
      const out = 1 - (live.air ?? 1)
      tmp.position.set(q.p.x + Math.sin(t * 7 + q.ph) * 0.15 + out * 3, q.p.y + Math.sin(t * 6 + q.ph * 2) * 0.15, q.p.z)
      tmp.scale.setScalar(0.08)
      tmp.updateMatrix()
      m.setMatrixAt(i, tmp.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} material={mat} frustumCulled={false}>
      <sphereGeometry args={[1, 8, 6]} />
    </instancedMesh>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  air: { at: [0, CY + 6, 4], text: 'Air' },
  vacuum: { at: [17, 8.4, 5], text: 'Vacuum pump' },
}

function Scene({ live }: { live: CutState }) {
  return (
    <Studio extent={40} sun={[-30, 56, 40]}>
      <Stand />
      <Tube live={live} />
      <Fallers live={live} />
      <Air live={live} />
      <Pump live={live} />
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]

export const fallingShort: ShortDef = {
  id: 'feather',
  title: 'The coin and the feather',
  lab: 'falling',
  tryLabel: 'Try it yourself',
  initial: { drop1: 0, drop2: 0, flip: 0, air: 1, showAir: 0, cutGlass: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  toby: { h: 26, at: [-14, 0, 8], lookAt: [0, 26, 0] },
  shots: [
    { say: 'A coin and a feather. Let go of both at once.', cam: [C(6, 34, 100), C(3, 31, 92)], look: C(3, 25, 0), fov: 30, focus: 70, cue: { at: 0.75, set: { drop1: 1 } }, toby: true },
    { say: 'The coin wins, easily.', cam: [C(3, 10, 22), C(2, 9, 19)], look: C(0, 7, 0), fov: 30, focus: 10 },
    { say: "You'd think heavier things simply fall faster.", cam: [C(-12, 30, 40), C(-9, 29, 36)], look: C(0, 28, 0), fov: 30, focus: 20, toby: true },
    { say: 'But the tube is full of air, and air pushes back on anything moving through it.', cam: [C(2, 30, 20), C(1.5, 29, 17)], look: C(0, 28, 0), fov: 28, focus: 8, cue: { at: 0.2, set: { showAir: 1, cutGlass: 1 } }, tags: ['air'] },
    { say: 'The feather is light and wide, so the air holds it back.', cam: [C(3.5, 18, 14), C(3, 17, 12)], look: C(1.3, 15, 0), fov: 28, focus: 5 },
    { say: 'Now pump the air out.', cam: [C(16, 14, 26), C(15, 12, 22)], look: C(14, 5, 2), fov: 30, focus: 12, cue: { at: 0.3, set: { air: 0 } }, tags: ['vacuum'] },
    { say: 'Turn the tube over, and try again.', cam: [C(-6, 32, 96), C(-4, 30, 90)], look: C(1, 26, 0), fov: 30, focus: 70, set: { showAir: 0, cutGlass: 0 }, cue: { at: 0.2, set: { flip: 1 } } },
    { say: 'This time, they fall side by side.', cam: [C(4, 30, 62), C(3, 27, 56)], look: C(0, 25, 0), fov: 30, focus: 40, cue: { at: 0.1, set: { drop2: 1 } } },
    { say: 'Without air, everything falls the same way, speeding up at exactly the same rate.', cam: [C(-8, 12, 26), C(-6, 10, 23)], look: C(0, 7, 0), fov: 30, focus: 14 },
    { say: 'Astronauts tried it on the Moon, with a hammer and a feather. They landed together.', cam: [C(8, 36, 100), C(5, 33, 92)], look: C(3, 25, 0), fov: 30, focus: 70 },
    { say: 'Try it yourself in the lab.', cam: [C(3, 31, 92), C(6, 34, 100)], look: C(3, 25, 0), fov: 30, focus: 70, toby: true },
  ],
}
