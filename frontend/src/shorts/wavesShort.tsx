// Short: how a string makes a note. A string 60 cm long runs from a vibrator, over a pulley, to a
// hanging weight that sets the tension. A flick sends a pulse that reflects upside down at the fixed
// end. Shaken steadily, outgoing and reflected waves add into standing waves: only whole numbers of
// half-wavelengths fit, f_n = n·v / 2L, so 2× the frequency gives 2 loops, 3× gives 3. Points that never
// move are nodes. More tension makes waves faster (v = √(T/μ)), so every note goes higher.
// The motion is shown slowed right down. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { materials, type CutState } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const X0 = -30
const LEN = 60
const Y = 14
const Z = 0
const SEG = 160
const AMP = 3.2

function shapeAt(x: number, t: number, live: CutState, st: { t0: number | null }) {
  // displacement of the string at x (0..LEN) and time t
  const pulse = live.pulse ?? 0
  let y = 0
  if (pulse > 0.5 && st.t0 !== null) {
    const s = (t - st.t0) * 30 // pulse speed, slowed
    const w = 3.2
    const bump = (c: number) => Math.exp(-((x - c) * (x - c)) / (w * w))
    if (s < LEN) y += 2.6 * bump(s)
    else if (s < 2 * LEN) y -= 2.6 * bump(2 * LEN - s) // reflected, upside down
  }
  const amp = live.amp ?? 0
  if (amp > 0.001) {
    const n = Math.max(1, Math.round(live.mode ?? 1))
    const w = 2 * Math.PI * 0.9 * n // slowed right down
    y += AMP * amp * Math.sin((n * Math.PI * x) / LEN) * Math.cos(w * t) * (n === 1 ? 1 : 0.85)
  }
  return y
}

function StringLine({ live }: { live: CutState }) {
  const geo = useMemo(() => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(X0, Y, Z), new THREE.Vector3(X0 + LEN, Y, Z)), SEG, 0.12, 8, false), [])
  const pts = useMemo(() => Array.from({ length: SEG + 1 }, (_, i) => new THREE.Vector3(X0 + (i / SEG) * LEN, Y, Z)), [])
  const st = useRef<{ t0: number | null }>({ t0: null })
  const mesh = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#c8382c', roughness: 0.45, clearcoat: 0.4 }), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if ((live.pulse ?? 0) > 0.5 && st.current.t0 === null) st.current.t0 = t
    if ((live.pulse ?? 0) <= 0.5) st.current.t0 = null
    pts.forEach((p, i) => {
      p.y = Y + shapeAt((i / SEG) * LEN, t, live, st.current)
    })
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), SEG, 0.12, 8, false)
    if (mesh.current) {
      mesh.current.geometry.dispose()
      mesh.current.geometry = g
    }
  })
  return <mesh ref={mesh} geometry={geo} material={mat} castShadow />
}

function Nodes({ live }: { live: CutState }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const mat = useMemo(() => glowMat('#9fe2ff', 3, 0), [])
  const tmp = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }) => {
    const n = Math.max(1, Math.round(live.mode ?? 1))
    const k = live.nodes ?? 0
    mat.opacity = k
    const m = ref.current
    if (!m) return
    m.visible = k > 0.01
    for (let i = 0; i < 9; i++) {
      const on = i <= n
      tmp.position.set(X0 + (i / n) * LEN, Y, Z + 0.05)
      tmp.scale.setScalar(on ? 0.24 * (1 + Math.sin(clock.elapsedTime * 4 + i) * 0.12) : 0)
      tmp.updateMatrix()
      m.setMatrixAt(i, tmp.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, 9]} material={mat} frustumCulled={false}>
      <sphereGeometry args={[1, 16, 12]} />
    </instancedMesh>
  )
}

function Vibrator({ live }: { live: CutState }) {
  const m = materials()
  const rod = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    const n = Math.max(1, Math.round(live.mode ?? 1))
    const shake = (live.amp ?? 0) * 0.35 * Math.sin(2 * Math.PI * 0.9 * n * clock.elapsedTime * 1)
    if (rod.current) rod.current.position.y = Y - 2.6 + shake
  })
  return (
    <group position={[X0 - 0.2, 0, Z]}>
      <mesh position={[-1.8, 4.4, 0]} castShadow receiveShadow>
        <boxGeometry args={[8, 8.8, 8]} />
        <meshPhysicalMaterial color="#25323d" roughness={0.35} clearcoat={0.5} />
      </mesh>
      <mesh position={[-1.8, 8.85, 0]} material={m.steel}>
        <cylinderGeometry args={[2.6, 2.6, 0.12, 40]} />
      </mesh>
      <mesh ref={rod} position={[0, Y - 2.6, 0]} material={m.brass} castShadow>
        <cylinderGeometry args={[0.35, 0.35, 5.6, 16]} />
      </mesh>
      <mesh position={[-4.2, 6.5, 4.02]} rotation-x={Math.PI / 2} material={m.steel}>
        <cylinderGeometry args={[0.7, 0.7, 0.5, 20]} />
      </mesh>
      <mesh position={[-1.4, 6.5, 4.03]}>
        <circleGeometry args={[0.32, 20]} />
        <meshBasicMaterial color={new THREE.Color('#ff5a3a').multiplyScalar(2)} toneMapped={false} />
      </mesh>
    </group>
  )
}

function PulleyAndWeight({ live }: { live: CutState }) {
  const m = materials()
  const wheel = useRef<THREE.Group>(null)
  const weights = useRef<THREE.Group>(null)
  useFrame(() => {
    if (weights.current) weights.current.scale.y = 1 + (live.tension ?? 0) * 0.9
  })
  const X = X0 + LEN + 1.2
  return (
    <group>
      <mesh position={[X + 4, 6.5, Z - 2.2]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.6, 0.6, 13, 16]} />
      </mesh>
      <mesh position={[X + 4, 0.5, Z - 2.2]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[7, 1, 7]} />
      </mesh>
      <mesh position={[X + 2, Y - 1.2, Z - 1.1]} rotation-z={Math.PI / 2} material={m.steel}>
        <cylinderGeometry args={[0.3, 0.3, 4.4, 12]} />
      </mesh>
      <group ref={wheel} position={[X, Y - 1.2, Z]}>
        <mesh rotation-x={Math.PI / 2} material={m.brass} castShadow>
          <cylinderGeometry args={[1.25, 1.25, 0.5, 40]} />
        </mesh>
        <mesh rotation-x={Math.PI / 2} material={m.steel}>
          <cylinderGeometry args={[0.35, 0.35, 0.7, 16]} />
        </mesh>
      </group>
      <mesh position={[X + 1.25, Y - 1.2 - 4, Z]} castShadow>
        <cylinderGeometry args={[0.12, 0.12, 8, 8]} />
        <meshPhysicalMaterial color="#c8382c" roughness={0.45} />
      </mesh>
      <group ref={weights} position={[X + 1.25, Y - 9.4, Z]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[0, -i * 1.05, 0]} material={m.brass} castShadow>
            <cylinderGeometry args={[1.5, 1.5, 0.95, 32]} />
          </mesh>
        ))}
      </group>
      {/* the string's fixed point on the vibrator rod */}
      <mesh position={[X0, Y, Z]} material={m.brass}>
        <sphereGeometry args={[0.32, 16, 12]} />
      </mesh>
    </group>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  fixed: { at: [X0 + LEN + 1, Y + 3.2, Z], text: 'Fixed end' },
  node: { at: [X0 + LEN / 2, Y - 3.2, Z], text: 'Node: never moves' },
  weight: { at: [X0 + LEN + 5, Y - 12, Z], text: 'Weight sets the tension' },
}

function Scene({ live }: { live: CutState }) {
  return (
    <Studio extent={40} sun={[-30, 50, 40]}>
      <Vibrator live={live} />
      <StringLine live={live} />
      <Nodes live={live} />
      <PulleyAndWeight live={live} />
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]

export const wavesShort: ShortDef = {
  id: 'string',
  title: 'How a string plays a note',
  lab: 'engine:waves',
  tryLabel: 'Find the patterns yourself',
  initial: { pulse: 0, amp: 0, mode: 1, nodes: 0, tension: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [4, 26, 84], look: [0, 10, 0], fov: 30 },
    // the harmonic the engine is showing; its frequency and wavelength are in the readouts
    map: (p) => ({ mode: Math.max(1, Math.round(Number(p.harmonic ?? 1))), amp: 1, nodes: 1, pulse: 0, tension: 0 }),
  },
  toby: { h: 24, at: [-46, 0, 8], lookAt: [0, 14, 0] },
  shots: [
    { say: 'How does a guitar string make a note?', cam: [C(4, 26, 84), C(2, 23, 74)], look: C(0, 10, Z), fov: 30, focus: 60, toby: true },
    { say: 'Flick one end, and a wave runs down the string.', cam: [C(-16, 20, 40), C(-10, 19, 38)], look: C(-8, Y, Z), fov: 30, focus: 30, cue: { at: 0.15, set: { pulse: 1 } } },
    { say: 'At the fixed end, it bounces back, upside down.', cam: [C(24, 18, 26), C(25, 17, 23)], look: C(22, Y, Z), fov: 28, focus: 12, tags: ['fixed'] },
    { say: 'Now shake it steadily. Here it is, slowed right down.', cam: [C(-30, 20, 30), C(-28, 19, 27)], look: C(-26, Y - 2, Z), fov: 28, focus: 10, set: { pulse: 0 }, cue: { at: 0.3, set: { amp: 1, mode: 1 } } },
    { say: 'Waves going out and waves coming back add together.', cam: [C(-6, 22, 52), C(-3, 20, 48)], look: C(0, Y, Z), fov: 30, focus: 40 },
    { say: 'At just the right rhythm, they lock into one big loop.', cam: [C(2, 18, 46), C(0, 17, 42)], look: C(0, Y, Z), fov: 30, focus: 40 },
    { say: 'Shake twice as fast, and it splits into two loops.', cam: [C(-12, 24, 54), C(-8, 22, 50)], look: C(0, Y, Z), fov: 30, focus: 40, cue: { at: 0.3, set: { mode: 2 } } },
    { say: 'The point in the middle never moves at all. That is a node.', cam: [C(3, 17, 16), C(2, 16, 13)], look: C(0, Y, Z), fov: 28, focus: 6, cue: { at: 0.2, set: { nodes: 1 } }, tags: ['node'] },
    { say: 'Three times as fast, three loops.', cam: [C(8, 22, 54), C(5, 21, 50)], look: C(0, Y, Z), fov: 30, focus: 40, cue: { at: 0.2, set: { mode: 3 } } },
    { say: 'A string can only ring in these whole-number patterns. That is why it plays a clear note.', cam: [C(-20, 16, 40), C(-16, 15, 36)], look: C(0, Y, Z), fov: 30, focus: 40 },
    { say: 'Pull it tighter, and waves travel faster, so every note goes higher.', cam: [C(38, 12, 24), C(36, 11, 21)], look: C(X0 + LEN + 1, Y - 8, Z), fov: 28, focus: 10, set: { nodes: 0 }, cue: { at: 0.3, set: { tension: 1 } }, tags: ['weight'] },
    { say: 'Find the patterns yourself in the lab.', cam: [C(2, 23, 74), C(4, 26, 84)], look: C(0, 10, Z), fov: 30, focus: 60, toby: true },
  ],
}
