// Short: why a pendulum keeps time. A solid brass bob and an oak bob of the same size hang side by side;
// cut open, the brass is over ten times heavier (8.5 vs about 0.75 g/cm³). Released together they stay
// in step: gravity pulls harder on the heavier bob, but it is harder to move, so the mass cancels.
// Only the length matters: T = 2π√(L/g). Here L = 42 cm (T ≈ 1.30 s) and a 12 cm one (T ≈ 0.69 s);
// a 1 m pendulum takes about 2.0 s there and back. Units are centimetres, g = 981 cm/s².

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type MutableRefObject, type ReactNode } from 'react'
import * as THREE from 'three'
import { CutPart, materials, ring, type CutState, type P } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const G = 981
const TOP = 60
const Z = -4
const L_LONG = 42
const L_SHORT = 12
const R_BOB = 2.6
const AMP = 0.32 // about 18°

const sphere = (r: number): P[] => {
  const pts: P[] = []
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI / 2 + (i / 24) * Math.PI
    pts.push([r * Math.cos(a), r * Math.sin(a)])
  }
  return pts
}

/** Swing angle: held aside while `pull` is on, then released from rest when `go` turns on. */
function useSwing(live: CutState, L: number, go: string, pull?: string, main = false) {
  const t0 = useRef<number | null>(null)
  return (t: number) => {
    // in the live lab, the main pendulum swings with the engine's period, amplitude and damping
    const engine = main && live.liveMode
    const w = engine && live.T ? (2 * Math.PI) / live.T : Math.sqrt(G / L)
    const amp = engine && live.amp !== undefined ? live.amp : AMP
    const on = engine || (live[go] ?? 0) > 0.5
    if (on && t0.current === null) t0.current = t
    if (!on) t0.current = null
    if (t0.current !== null) {
      const dt = t - t0.current
      return amp * Math.cos(w * dt) * (engine ? Math.exp(-(live.damping ?? 0) * dt) : 1)
    }
    return amp * (pull ? (live[pull] ?? 0) : 0)
  }
}

function Trail({ src, live, color = '#ffc46b' }: { src: MutableRefObject<THREE.Vector3>; live: CutState; color?: string }) {
  const N = 46
  const ref = useRef<THREE.InstancedMesh>(null)
  const pts = useMemo(() => Array.from({ length: N }, () => new THREE.Vector3(0, -99, 0)), [])
  const acc = useRef(0)
  const head = useRef(0)
  const tmp = useMemo(() => new THREE.Object3D(), [])
  const mat = useMemo(() => glowMat(color, 3), [color])
  useFrame((_, dt) => {
    const on = live.trail ?? 0
    acc.current += dt
    if (acc.current > 1 / 34) {
      acc.current = 0
      head.current = (head.current + 1) % N
      pts[head.current].copy(src.current)
    }
    const m = ref.current
    if (!m) return
    m.visible = on > 0.02
    mat.opacity = on
    for (let i = 0; i < N; i++) {
      const age = (head.current - i + N) % N
      tmp.position.copy(pts[i])
      tmp.scale.setScalar(Math.max(0, 1 - age / N) * 0.48)
      tmp.updateMatrix()
      m.setMatrixAt(i, tmp.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} material={mat} frustumCulled={false}>
      <sphereGeometry args={[1, 10, 8]} />
    </instancedMesh>
  )
}

function Pendulum({ x, L: L0, live, go, pull, bob, gate, trail, main = false }: { x: number; L: number; live: CutState; go: string; pull?: string; bob: ReactNode; gate?: string; trail?: boolean; main?: boolean }) {
  const arm = useRef<THREE.Group>(null)
  const root = useRef<THREE.Group>(null)
  const thread = useRef<THREE.Mesh>(null)
  const weight = useRef<THREE.Group>(null)
  const angle = useSwing(live, L0, go, pull, main)
  const pos = useRef(new THREE.Vector3())
  useFrame(({ clock }) => {
    // the live lab draws the student's length (to fit the frame) and hides the other pendulums
    const L = main && live.liveMode && live.L ? live.L : L0
    const th = angle(clock.elapsedTime)
    if (arm.current) arm.current.rotation.z = th
    if (thread.current) {
      thread.current.scale.y = L
      thread.current.position.y = -L / 2
    }
    if (weight.current) weight.current.position.y = -L - R_BOB + 0.2
    pos.current.set(x + L * Math.sin(th), TOP - L * Math.cos(th), Z + 0.2)
    if (root.current) {
      const k = live.liveMode && !main ? 0 : gate ? (live[gate] ?? 0) : 1
      root.current.visible = k > 0.02
      root.current.position.y = (1 - k) * 30
    }
  })
  const m = materials()
  return (
    <>
      <group ref={root}>
        <group position={[x, TOP, Z]}>
          <mesh material={m.brass} castShadow>
            <cylinderGeometry args={[0.5, 0.5, 1.4, 20]} />
          </mesh>
          <group ref={arm}>
            <mesh ref={thread} position={[0, -L0 / 2, 0]} scale-y={L0} castShadow>
              <cylinderGeometry args={[0.05, 0.05, 1, 6]} />
              <meshStandardMaterial color="#2c2a28" roughness={0.8} />
            </mesh>
            <group ref={weight} position={[0, -L0 - R_BOB + 0.2, 0]}>
              {bob}
            </group>
          </group>
        </group>
      </group>
      {trail && <Trail src={pos} live={live} />}
    </>
  )
}

function Bob({ mat, live, r = R_BOB }: { mat: THREE.Material; live: CutState; r?: number }) {
  const m = materials()
  const poly = useMemo(() => sphere(r), [r])
  // turned so the cut face looks at the camera
  return (
    <group rotation-y={Math.PI / 2}>
      <CutPart poly={poly} mat={mat} live={live} cut="cutBobs" slide={r * 2.4} segments={64} round={0} />
      <CutPart poly={ring(0, 0.45, r - 0.2, r + 0.5)} mat={m.brass} live={live} cut="cutBobs" slide={r * 2.4} segments={20} />
    </group>
  )
}

function Frame() {
  const m = materials()
  return (
    <group>
      <mesh position={[0, 1, Z]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[48, 2, 16]} />
      </mesh>
      {[-22, 22].map((x) => (
        <mesh key={x} position={[x, 31.5, Z]} material={m.steel} castShadow>
          <cylinderGeometry args={[0.8, 0.8, 59, 24]} />
        </mesh>
      ))}
      <mesh position={[0, TOP + 0.9, Z]} rotation-z={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[0.75, 0.75, 45.6, 24]} />
      </mesh>
      {[-22, 22].map((x) => (
        <mesh key={x} position={[x, TOP + 0.9, Z]} material={m.brass} castShadow>
          <boxGeometry args={[2.4, 2.4, 2.4]} />
        </mesh>
      ))}
    </group>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  brass: { at: [-9, TOP - L_LONG - R_BOB - 3.6, Z + 1], text: 'Solid brass' },
  oak: { at: [3, TOP - L_LONG - R_BOB - 3.6, Z + 1], text: 'Oak' },
  long: { at: [-9, TOP - 8, Z + 1], text: 'Long' },
  short: { at: [15, TOP - 4, Z + 1], text: 'Short' },
}

function Scene({ live }: { live: CutState }) {
  const m = materials()
  return (
    <Studio extent={50} sun={[-40, 70, 55]}>
      <Frame />
      <Pendulum x={-9} L={L_LONG} live={live} go="swing" pull="pull" bob={<Bob mat={m.brass} live={live} />} trail main />
      <Pendulum x={3} L={L_LONG} live={live} go="swing" pull="pull" bob={<Bob mat={m.oakBlock} live={live} />} />
      <Pendulum x={14} L={L_SHORT} live={live} go="shortGo" bob={<Bob mat={m.steel} live={live} r={1.6} />} gate="short" />
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]
const BOB_Y = TOP - L_LONG - R_BOB

export const pendulumShort: ShortDef = {
  id: 'pendulum',
  title: 'Why a pendulum keeps perfect time',
  lab: 'engine:pendulum',
  tryLabel: 'Change the length yourself',
  initial: { swing: 0, pull: 0, cutBobs: 0, trail: 0, short: 0, shortGo: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [10, 40, 118], look: [-6, 30, Z], fov: 30 },
    // length drawn to fit the frame (14 to 54 cm, growing with √length, as the period does);
    // the swing's amplitude, period and damping are the engine's
    map: (p, r) => ({
      L: Math.min(54, Math.max(14, 42 * Math.sqrt(Number(p.length ?? 1)))),
      amp: THREE.MathUtils.degToRad(Number(p.amplitude_deg ?? 30)),
      T: r.period_exact ?? r.period_measured ?? 0,
      damping: Number(p.damping ?? 0),
      trail: 1,
    }),
  },
  toby: { h: 30, at: [36, 0, 12], lookAt: [0, 20, -4] },
  shots: [
    { say: 'A heavy ball and a light one. Which swings faster?', cam: [C(12, 46, 150), C(8, 44, 136)], look: C(0, 32, Z), fov: 30, focus: 80, toby: true },
    { say: 'This one is solid brass.', cam: [C(-4, BOB_Y + 5, 22), C(-6, BOB_Y + 4, 17)], look: C(-9, BOB_Y, Z), fov: 26, focus: 4, cue: { at: 0.3, set: { cutBobs: 1 } }, tags: ['brass'] },
    { say: 'This one is oak. Same size, but the brass is far heavier.', cam: [C(8, BOB_Y + 5, 21), C(6, BOB_Y + 4, 16.5)], look: C(3, BOB_Y, Z), fov: 26, focus: 4, tags: ['oak'] },
    { say: "You'd think the heavy one swings faster.", cam: [C(-24, 30, 62), C(-20, 28, 54)], look: C(-3, 24, Z), fov: 28, focus: 30, set: { cutBobs: 0 }, cue: { at: 0.3, set: { pull: 1 } }, toby: true },
    { say: 'Let go of both at once,', cam: [C(0, 26, 64), C(0, 25, 58)], look: C(-3, 22, Z), fov: 28, focus: 30, cue: { at: 0.55, set: { swing: 1 } } },
    { say: 'and they stay perfectly in step.', cam: [C(-34, 16, 30), C(-30, 17, 26)], look: C(-2, 18, Z), fov: 26, focus: 12 },
    { say: 'Gravity pulls harder on the heavy ball, but it is also harder to move. The two cancel out.', cam: [C(-12, 22, 22), C(-10.5, 21, 18)], look: C(-9, BOB_Y + 1, Z), fov: 26, focus: 8 },
    { say: 'Now watch where it moves fastest.', cam: [C(-9, 20, 40), C(-9, 21, 36)], look: C(-9, 22, Z), fov: 28, focus: 14, cue: { at: 0.3, set: { trail: 1 } } },
    { say: 'The dots spread out at the bottom, and bunch up at the ends, where it stops to turn back.', cam: [C(-9, 21, 34), C(-9, 21, 31)], look: C(-9, 21, Z), fov: 28, focus: 12 },
    { say: 'So what does change the timing? The length.', cam: [C(22, 52, 34), C(19, 50, 30)], look: C(10, 46, Z), fov: 28, focus: 14, set: { trail: 0 }, cue: { at: 0.4, set: { short: 1 } }, tags: ['long', 'short'] },
    { say: 'A shorter string swings much faster.', cam: [C(14, 48, 30), C(14, 48, 26)], look: C(10, 44, Z), fov: 30, focus: 14, cue: { at: 0.1, set: { shortGo: 1 } }, tags: ['long', 'short'] },
    { say: 'Only the length sets the beat. Longer swings slower, shorter swings faster.', cam: [C(6, 44, 140), C(3, 42, 128)], look: C(2, 32, Z), fov: 30, focus: 80 },
    { say: 'That is why clocks used them to keep time.', cam: [C(-14, 30, 70), C(-10, 30, 62)], look: C(0, 30, Z), fov: 30, focus: 40 },
    { say: 'Now change the length yourself in the lab.', cam: [C(10, 44, 136), C(15, 46, 146)], look: C(1, 32, Z), fov: 30, focus: 80, toby: true },
  ],
}
