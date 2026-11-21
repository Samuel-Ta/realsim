// Short: measuring a ball's speed with a block of wood (a ballistic pendulum). A 50 g steel ball at
// 5 m/s hits a 450 g wooden block with a clay face, hung on strings 30 cm long, and sticks. Momentum is
// shared: 0.05 × 5 = 0.5 × 0.5, so the block and ball move off at 0.5 m/s. The swing turns that speed
// into height: h = v²/2g ≈ 1.27 cm, a swing of about 17°. Measure h, and you can work back to the
// ball's speed. Before high-speed cameras this is how bullets were timed (Benjamin Robins, 1742).
// Motion slowed down. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { materials, type CutState } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const SLOW = 3
const L = 30
const PIV = 50 // height of the pivots
const BW = 10 // block size
const BH = 6
const BD = 6
const CLAY = 1.2
const V_BALL = 500 / SLOW / 6 // the ball's flight, slowed further so it can be seen
const H_RISE = (50 * 50) / (2 * 981) // 1.27 cm from 0.5 m/s
const TH_MAX = Math.acos(1 - H_RISE / L)
const W = Math.sqrt(981 / L) / SLOW
const BALL_R = 1.15
const START_X = -34
const HIT_X = -BW / 2 - CLAY + 0.6 // where the ball stops, in the clay

function useStory(live: CutState) {
  const t0 = useRef<number | null>(null)
  return (t: number) => {
    // the live lab fires again and again, and swings to the engine's angle
    const go = live.liveMode ? true : (live.go ?? 0) > 0.5
    const thMax = live.liveMode && live.theta !== undefined ? live.theta : TH_MAX
    if (go && t0.current === null) t0.current = t
    if (!go) t0.current = null
    if (t0.current === null) return { ballX: START_X, th: 0, hit: false }
    let dt = t - t0.current
    const tHit = (HIT_X - START_X) / V_BALL
    if (live.liveMode && dt > tHit + 7) {
      t0.current = t
      dt = 0
    }
    if (dt < tHit) return { ballX: START_X + V_BALL * dt, th: 0, hit: false }
    const s = dt - tHit
    return { ballX: HIT_X, th: thMax * Math.sin(W * s) * Math.exp(-0.12 * s), hit: true }
  }
}

function Block({ live, th, ballX }: { live: CutState; th: MutableRefObject<number>; ballX: MutableRefObject<number> }) {
  const m = materials()
  const g = useRef<THREE.Group>(null)
  const front = useRef<THREE.Group>(null)
  const ball = useRef<THREE.Mesh>(null)
  const strings = useRef<(THREE.Mesh | null)[]>([])
  const fade = useMemo(() => {
    const a = m.oakBlock.clone()
    a.transparent = true
    const c = new THREE.MeshStandardMaterial({ color: '#8e6f5a', roughness: 0.95, transparent: true })
    return { wood: a, clay: c }
  }, [m.oakBlock])
  const clay = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8e6f5a', roughness: 0.95 }), [])
  const strMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2c2a28', roughness: 0.8 }), [])
  useFrame(() => {
    const a = th.current
    const dx = L * Math.sin(a)
    const dy = L - L * Math.cos(a)
    if (g.current) g.current.position.set(dx, PIV - L - BH / 2 + dy, 0)
    const k = live.cutBlock ?? 0
    if (front.current) {
      front.current.visible = k < 0.995
      front.current.position.z = k * 9
      fade.wood.opacity = fade.clay.opacity = (1 - k) ** 1.5
    }
    if (ball.current) ball.current.position.set(ballX.current + (th.current !== 0 ? dx : 0), PIV - L - BH / 2 + dy, 0)
    strings.current.forEach((s, i) => {
      if (!s) return
      const px = i % 2 === 0 ? -3 : 3
      const pz = i < 2 ? -2 : 2
      s.position.set(px + dx / 2, PIV - L / 2 + dy / 2, pz)
      s.rotation.set(0, 0, a)
    })
  })
  return (
    <>
      <group ref={g}>
        {/* back half, always there */}
        <mesh position={[0, 0, -BD / 4]} material={m.oakBlock} castShadow receiveShadow>
          <boxGeometry args={[BW, BH, BD / 2]} />
        </mesh>
        <mesh position={[-BW / 2 - CLAY / 2, 0, -BD / 4]} material={clay} castShadow receiveShadow>
          <boxGeometry args={[CLAY, BH - 0.4, BD / 2 - 0.2]} />
        </mesh>
        {/* front half: slides away when the block is cut open */}
        <group ref={front}>
          <mesh position={[0, 0, BD / 4]} material={fade.wood} castShadow>
            <boxGeometry args={[BW, BH, BD / 2]} />
          </mesh>
          <mesh position={[-BW / 2 - CLAY / 2, 0, BD / 4]} material={fade.clay} castShadow>
            <boxGeometry args={[CLAY, BH - 0.4, BD / 2 - 0.2]} />
          </mesh>
        </group>
        {[-3, 3].map((x) => (
          <mesh key={x} position={[x, BH / 2 + 0.2, 0]} material={m.brass}>
            <boxGeometry args={[0.8, 0.4, BD]} />
          </mesh>
        ))}
      </group>
      <group position={[0, 0, 0]}>
        <mesh ref={ball} material={m.steel} castShadow>
          <sphereGeometry args={[BALL_R, 40, 28]} />
        </mesh>
      </group>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} ref={(s) => void (strings.current[i] = s)} material={strMat}>
          <cylinderGeometry args={[0.05, 0.05, L, 6]} />
        </mesh>
      ))}
    </>
  )
}

function Frame() {
  const m = materials()
  return (
    <group>
      <mesh position={[0, 0.6, 0]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[30, 1.2, 14]} />
      </mesh>
      {[-12, 12].map((x) => (
        <mesh key={x} position={[x, PIV / 2 + 0.6, -5]} material={m.steel} castShadow>
          <cylinderGeometry args={[0.7, 0.7, PIV, 20]} />
        </mesh>
      ))}
      <mesh position={[0, PIV, -5]} rotation-z={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[0.6, 0.6, 25.4, 20]} />
      </mesh>
      {[-2, 2].map((z) => (
        <mesh key={z} position={[0, PIV, z]} rotation-z={Math.PI / 2} material={m.steel} castShadow>
          <cylinderGeometry args={[0.35, 0.35, 8, 12]} />
        </mesh>
      ))}
      {[-4, 4].map((x) => (
        <mesh key={x} position={[x, PIV, -1.5]} rotation-x={Math.PI / 2} material={m.steel}>
          <cylinderGeometry args={[0.3, 0.3, 7, 10]} />
        </mesh>
      ))}
    </group>
  )
}

function Launcher() {
  const m = materials()
  const y = PIV - L - BH / 2
  return (
    <group position={[START_X - 4, y, 0]}>
      <mesh rotation-z={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[1.5, 1.5, 9, 32]} />
      </mesh>
      <mesh position={[4.6, 0, 0]} rotation-z={Math.PI / 2} material={m.brass}>
        <cylinderGeometry args={[1.62, 1.62, 0.6, 32]} />
      </mesh>
      <mesh position={[0, -(y - 0.6) / 2 - 1.2, 0]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.5, 0.5, y - 1.8, 16]} />
      </mesh>
      <mesh position={[0, -y + 0.5, 0]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[8, 1, 7]} />
      </mesh>
    </group>
  )
}

function Heights({ live }: { live: CutState }) {
  const mat = useMemo(() => glowMat('#9fe2ff', 2.2, 0), [])
  useFrame(() => {
    mat.opacity = live.heights ?? 0
  })
  const y0 = PIV - L - BH / 2 + BH / 2
  return (
    <group position={[BW / 2 + 5.5, 0, 3.2]}>
      {[0, H_RISE].map((h) => (
        <mesh key={h} position={[0, y0 + h, 0]} rotation-z={Math.PI / 2} material={mat}>
          <cylinderGeometry args={[0.05, 0.05, 6, 8]} />
        </mesh>
      ))}
    </group>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  ball: { at: [START_X, PIV - L + 1, 2], text: 'Steel ball' },
  block: { at: [0, PIV - L + 2.8, 4], text: 'Wooden block' },
  inside: { at: [HIT_X, PIV - L - BH / 2 - 2.6, 1], text: 'Buried in the clay' },
  rise: { at: [BW / 2 + 9.5, PIV - L + H_RISE / 2, 3.2], text: 'How high it rises' },
}

function Scene({ live }: { live: CutState }) {
  const story = useStory(live)
  const th = useRef(0)
  const ballX = useRef(START_X)
  useFrame(({ clock }) => {
    const s = story(clock.elapsedTime)
    th.current = s.th
    ballX.current = s.ballX
  })
  return (
    <Studio extent={44} sun={[-30, 60, 44]}>
      <Frame />
      <Launcher />
      <Block live={live} th={th} ballX={ballX} />
      <Heights live={live} />
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]
const BY = PIV - L - BH / 2

export const ballisticShort: ShortDef = {
  id: 'ballistic',
  title: 'Timing a ball with a block of wood',
  lab: 'engine:ballistic',
  tryLabel: 'Try it yourself',
  initial: { go: 0, cutBlock: 0, heights: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [-10, 34, 84], look: [-12, 26, 0], fov: 30 },
    // the swing angle is the engine's
    map: (_p, r) => ({ theta: THREE.MathUtils.degToRad(r.theta ?? 17) }),
  },
  toby: { h: 26, at: [22, 0, 10], lookAt: [-6, 18, 0] },
  shots: [
    { say: 'How fast is this ball? You can measure it with a block of wood.', cam: [C(-10, 34, 84), C(-9, 32, 76)], look: C(-12, 26, 0), fov: 30, focus: 60, tags: ['ball', 'block'], toby: true },
    { say: 'Fire it into a hanging block.', cam: [C(-24, BY + 6, 30), C(-20, BY + 5, 27)], look: C(-12, BY, 0), fov: 30, focus: 20, cue: { at: 0.35, set: { go: 1 } } },
    { say: 'It sticks, and the block swings up.', cam: [C(4, BY + 6, 40), C(3, BY + 6, 36)], look: C(0, BY + 4, 0), fov: 30, focus: 24 },
    { say: 'Cut the block open. The ball is buried in the clay.', cam: [C(-10, BY + 4, 16), C(-8.5, BY + 3, 13)], look: C(-5, BY, 0), fov: 28, focus: 6, cue: { at: 0.3, set: { cutBlock: 1 } }, tags: ['inside'] },
    { say: 'In the hit, the ball shares its momentum with the block.', cam: [C(-16, 30, 50), C(-14, 29, 46)], look: C(-4, BY + 2, 0), fov: 30, focus: 30, set: { cutBlock: 0 } },
    { say: 'The light, fast ball and the heavy block end up moving together, much more slowly.', cam: [C(6, BY + 8, 34), C(4, BY + 7, 30)], look: C(0, BY + 3, 0), fov: 30, focus: 20 },
    { say: 'Then the swing turns that speed into height. It rises only a little.', cam: [C(14, BY + 4, 22), C(12, BY + 4, 19)], look: C(6, BY + 3, 0), fov: 28, focus: 8, cue: { at: 0.25, set: { heights: 1 } }, tags: ['rise'] },
    { say: 'Measure that height, and you can work backwards to the speed of the ball.', cam: [C(-6, 34, 64), C(-4, 32, 58)], look: C(-4, 26, 0), fov: 30, focus: 40 },
    { say: 'Before fast cameras, this is how people timed bullets.', cam: [C(-30, BY + 3, 18), C(-28, BY + 2.6, 15)], look: C(-36, BY, 0), fov: 28, focus: 8, set: { heights: 0 } },
    { say: 'Try it yourself in the lab.', cam: [C(-9, 32, 76), C(-10, 34, 84)], look: C(-12, 26, 0), fov: 30, focus: 60, toby: true },
  ],
}
