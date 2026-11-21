// Dr. Toby, RealSim's tutor (the code keeps the old name, Luna): a Russian Blue cat scientist in a white lab coat and gold-rimmed goggles,
// sitting on a stack of textbooks with a test tube in his paw. An original character, built here from
// primitives and drawn textures (no external artwork).
// He is presentation only: he breathes, blinks, sways his tail, nods while he speaks and points at
// what a lesson is about. He reads the scene; he never changes it.

import { Line, useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { SceneGraph } from '../scene/SceneGraph'
import { mouth as voice } from '../teaching/speech'
import { targetPoint } from './buddy'
import { MOTION_COLORS } from './config/palettes'
import type { BuddyState, Poses } from './view'

// --- drawn textures (canvas): fur and cloth ----------------------------------------------------------

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, seed = 3) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!, rng(seed))
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** Fine speckle so flat colours read as cloth. */
function speckle(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, alpha = 0.06) {
  for (let i = 0; i < (w * h) / 18; i++) {
    g.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1)
  }
}

/** Short soft strokes: the dense, silvery coat of a Russian Blue. */
function fur(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, base: string, n = 9000) {
  g.fillStyle = base
  g.fillRect(0, 0, w, h)
  g.lineCap = 'round'
  for (let i = 0; i < n; i++) {
    const x = r() * w
    const y = r() * h
    const l = 3 + r() * 6
    const a = Math.PI / 2 + (r() - 0.5) * 0.7
    const light = r() > 0.55
    g.strokeStyle = light ? `rgba(214, 222, 236, ${0.1 + r() * 0.14})` : `rgba(40, 46, 58, ${0.08 + r() * 0.12})`
    g.lineWidth = 1 + r()
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
    g.stroke()
  }
}

const FUR = '#7c8595' // blue-grey
const FUR_DARK = '#6f7888'
const COAT = '#f3f4f6'

function useTextures() {
  return useMemo(() => {
    // the head: blue-grey all over, a touch lighter on the muzzle (front is the middle of the map)
    const head = canvas(1024, 512, (g, r) => {
      fur(g, 1024, 512, r, FUR, 16000)
      const muzzle = g.createRadialGradient(512, 330, 10, 512, 330, 150)
      muzzle.addColorStop(0, 'rgba(160, 170, 186, 0.55)')
      muzzle.addColorStop(1, 'rgba(160, 170, 186, 0)')
      g.fillStyle = muzzle
      g.fillRect(300, 150, 424, 362)
    }, 7)
    const body = canvas(512, 512, (g, r) => fur(g, 512, 512, r, FUR_DARK, 9000), 11)
    // the lab coat: crisp white cotton
    const coat = canvas(512, 512, (g, r) => {
      g.fillStyle = COAT
      g.fillRect(0, 0, 512, 512)
      speckle(g, 512, 512, r, 0.035)
    }, 5)
    // a shared fabric weave for bump
    const weave = canvas(128, 128, (g, r) => {
      g.fillStyle = '#808080'
      g.fillRect(0, 0, 128, 128)
      for (let y = 0; y < 128; y += 4)
        for (let x = 0; x < 128; x += 4) {
          g.fillStyle = (x + y) % 8 ? '#9a9a9a' : '#666'
          g.fillRect(x, y, 3, 3)
        }
      speckle(g, 128, 128, r, 0.2)
    }, 17)
    weave.colorSpace = THREE.NoColorSpace
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping
    weave.repeat.set(8, 8)
    return { head, body, coat, weave }
  }, [])
}

// --- the model -------------------------------------------------------------------------------------

type Tex = ReturnType<typeof useTextures>

/** Soft fur or cloth: a sheen like real fibres. */
function Soft({ map, color = '#ffffff', weave, sheen = '#ffffff', bump = 0.003 }: { map?: THREE.Texture; color?: string; weave: THREE.Texture; sheen?: string; bump?: number }) {
  return <meshPhysicalMaterial map={map} color={color} roughness={0.85} metalness={0} sheen={1} sheenRoughness={0.4} sheenColor={sheen} bumpMap={weave} bumpScale={bump} />
}

/** Three hardback textbooks, stacked a little askew: the tutor's seat. Top of the stack at y = 0. */
function Books() {
  const books: { c: string; y: number; rot: number; w: number }[] = [
    { c: '#2c4a8a', y: -0.045, rot: 0.06, w: 0.62 },
    { c: '#7a2d34', y: -0.14, rot: -0.08, w: 0.66 },
    { c: '#2f5446', y: -0.235, rot: 0.03, w: 0.7 },
  ]
  return (
    <group>
      {books.map((b, i) => (
        <group key={i} position={[0, b.y, 0]} rotation-y={b.rot}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[b.w, 0.09, 0.44]} />
            <meshPhysicalMaterial color={b.c} roughness={0.55} clearcoat={0.3} />
          </mesh>
          {/* the page block, cream, set in from the covers */}
          <mesh position={[0.012, 0, 0.012]}>
            <boxGeometry args={[b.w - 0.03, 0.072, 0.44]} />
            <meshStandardMaterial color="#efe7d4" roughness={0.9} />
          </mesh>
          {/* a gold band on the spine */}
          <mesh position={[-b.w / 2 - 0.001, 0, 0]}>
            <boxGeometry args={[0.004, 0.02, 0.3]} />
            <meshStandardMaterial color="#c9a24a" metalness={1} roughness={0.3} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export interface LunaPose {
  speaking: boolean
  pointing: boolean
}

/** The cat herself, about 0.75 units tall, sitting at the origin. */
function Cat({ tex, pose }: { tex: Tex; pose: LunaPose }) {
  const head = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const eyes = useRef<THREE.Group[]>([])
  const mouth = useRef<THREE.Mesh>(null)
  const lips = useRef<THREE.Group>(null)
  const tail = useRef<THREE.Group>(null)
  const armR = useRef<THREE.Group>(null)
  const ears = useRef<THREE.Mesh[]>([])
  const blink = useRef({ next: 2.5, until: 0 })
  const shape = useRef({ open: 0, round: 0 })
  const whiskers = useMemo(() => {
    const out: THREE.Vector3[][] = []
    for (const s of [-1, 1])
      for (const k of [-1, 0, 1]) out.push([new THREE.Vector3(s * 0.085, 0.395 + k * 0.012, 0.15), new THREE.Vector3(s * 0.27, 0.41 + k * 0.045, 0.1)])
    return out
  }, [])
  const tailCurve = useMemo(
    () => new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.12, 0.02, -0.04), new THREE.Vector3(0.22, 0.12, -0.02), new THREE.Vector3(0.24, 0.27, 0.02)]),
    [],
  )
  const mouthCurve = useMemo(
    () => new THREE.CatmullRomCurve3([new THREE.Vector3(-0.03, 0.006, 0), new THREE.Vector3(-0.015, -0.008, 0.004), new THREE.Vector3(0, 0, 0.006), new THREE.Vector3(0.015, -0.008, 0.004), new THREE.Vector3(0.03, 0.006, 0)]),
    [],
  )

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const talk = pose.speaking ? 1 : 0
    if (body.current) body.current.scale.set(1, 1 + Math.sin(t * 1.8) * 0.012, 1)
    if (head.current) {
      head.current.rotation.z = Math.sin(t * 0.55) * 0.07 + 0.08
      head.current.rotation.x = talk * Math.sin(t * 7.5) * 0.045 - 0.04
      head.current.rotation.y = Math.sin(t * 0.37) * 0.12
    }
    // blink every few seconds
    const b = blink.current
    if (t > b.next) {
      b.until = t + 0.13
      b.next = t + 2.2 + ((t * 7.31) % 3)
    }
    const lid = t < b.until ? 0.12 : 1
    eyes.current.forEach((e) => e && (e.scale.y = lid))
    // lips: follow the spoken line when there is one (see teaching/speech), else a natural talking rhythm
    let open = 0
    let round = 0
    if (talk && voice.active) {
      open = voice.open
      round = voice.round
    } else if (talk) {
      open = Math.max(0, Math.sin(t * 10.5)) * (0.55 + 0.45 * Math.sin(t * 2.7 + 1)) * 0.85
      round = 0.25 + 0.25 * Math.sin(t * 1.9)
    }
    const m = shape.current
    m.open += (open - m.open) * 0.45
    m.round += (round - m.round) * 0.35
    if (lips.current) {
      lips.current.visible = m.open > 0.03
      lips.current.scale.set(1 - m.round * 0.45, 0.1 + m.open, 1)
    }
    if (mouth.current) mouth.current.position.y = 0.012 - m.open * 0.006
    if (tail.current) tail.current.rotation.y = Math.sin(t * 1.1) * 0.35
    ears.current.forEach((e, i) => e && (e.rotation.x = Math.max(0, Math.sin(t * 0.9 + i * 2.1) - 0.93) * 3))
    if (armR.current) {
      // the right paw rests on her cheek (thinking); it reaches out when she points
      const target = pose.pointing ? -1.9 : -2.55
      armR.current.rotation.z += (target - armR.current.rotation.z) * 0.08
    }
  })

  const paw = <Soft color="#8a93a3" map={tex.body} weave={tex.weave} sheen="#dfe6f2" />
  const coat = <Soft map={tex.coat} weave={tex.weave} sheen="#ffffff" />
  const gold = <meshPhysicalMaterial color="#c9a24a" metalness={1} roughness={0.22} clearcoat={0.6} />
  return (
    <group>
      {/* body: the white lab coat */}
      <group ref={body}>
        <mesh position={[0, 0.17, 0]} castShadow>
          <capsuleGeometry args={[0.13, 0.12, 8, 24]} />
          {coat}
        </mesh>
        {/* fur at the open collar */}
        <mesh position={[0, 0.25, 0.1]} scale={[1, 1.1, 0.5]}>
          <sphereGeometry args={[0.055, 20, 14]} />
          <Soft map={tex.body} weave={tex.weave} sheen="#dfe6f2" />
        </mesh>
        {/* lapels */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.045, 0.24, 0.122]} rotation={[-0.18, 0, s * 0.42]}>
            <boxGeometry args={[0.04, 0.12, 0.012]} />
            <meshPhysicalMaterial color="#e7e9ed" roughness={0.75} sheen={1} sheenColor="#ffffff" />
          </mesh>
        ))}
        {/* buttons down the front */}
        {[0.17, 0.11].map((y) => (
          <mesh key={y} position={[0, y, 0.13]}>
            <sphereGeometry args={[0.009, 12, 8]} />
            <meshStandardMaterial color="#c4c8cf" roughness={0.4} />
          </mesh>
        ))}
        {/* breast pocket with a pen */}
        <mesh position={[-0.07, 0.19, 0.118]} rotation-x={-0.1}>
          <boxGeometry args={[0.06, 0.05, 0.01]} />
          <meshPhysicalMaterial color="#eceef1" roughness={0.75} />
        </mesh>
        <mesh position={[-0.08, 0.225, 0.122]}>
          <cylinderGeometry args={[0.006, 0.006, 0.07, 10]} />
          <meshStandardMaterial color="#2c4fb8" roughness={0.4} />
        </mesh>
        <mesh position={[-0.08, 0.255, 0.128]}>
          <boxGeometry args={[0.004, 0.03, 0.004]} />
          <meshStandardMaterial color="#c0c6ce" metalness={1} roughness={0.3} />
        </mesh>
        {/* legs and feet, stretched out over the books' edge */}
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.07, 0.05, 0.06]} rotation-x={1.25}>
            <mesh position={[0, 0.07, 0]} castShadow>
              <capsuleGeometry args={[0.058, 0.08, 6, 16]} />
              {coat}
            </mesh>
            <mesh position={[0, 0.17, 0.012]} castShadow scale={[1, 1.15, 0.9]}>
              <sphereGeometry args={[0.062, 24, 16]} />
              {paw}
            </mesh>
          </group>
        ))}
        {/* left arm: holding a test tube */}
        <group position={[-0.13, 0.26, 0.02]} rotation-z={-0.35} rotation-x={-0.6}>
          <mesh position={[0, -0.07, 0]} castShadow>
            <capsuleGeometry args={[0.042, 0.1, 6, 16]} />
            {coat}
          </mesh>
          <mesh position={[0, -0.15, 0]}>
            <sphereGeometry args={[0.048, 20, 14]} />
            {paw}
          </mesh>
          <group position={[0.01, -0.17, 0.05]} rotation-x={0.7}>
            <mesh>
              <cylinderGeometry args={[0.016, 0.016, 0.14, 20, 1, true]} />
              <meshPhysicalMaterial color="#ffffff" roughness={0.05} transparent opacity={0.35} clearcoat={1} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, -0.035, 0]}>
              <cylinderGeometry args={[0.014, 0.014, 0.06, 20]} />
              <meshPhysicalMaterial color="#e8892c" roughness={0.15} transparent opacity={0.85} clearcoat={1} />
            </mesh>
            <mesh position={[0, -0.07, 0]}>
              <sphereGeometry args={[0.016, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
              <meshPhysicalMaterial color="#e8892c" roughness={0.15} transparent opacity={0.85} />
            </mesh>
          </group>
        </group>
        {/* right arm: paw on the cheek, or pointing */}
        <group ref={armR} position={[0.13, 0.27, 0.03]} rotation-z={-2.55} rotation-x={-0.45}>
          <mesh position={[0, -0.07, 0]} castShadow>
            <capsuleGeometry args={[0.042, 0.1, 6, 16]} />
            {coat}
          </mesh>
          <mesh position={[0, -0.15, 0]}>
            <sphereGeometry args={[0.05, 20, 14]} />
            {paw}
          </mesh>
        </group>
        {/* tail */}
        <group ref={tail} position={[0.1, 0.06, -0.1]}>
          <mesh castShadow>
            <tubeGeometry args={[tailCurve, 32, 0.035, 12, false]} />
            <Soft map={tex.body} weave={tex.weave} sheen="#dfe6f2" />
          </mesh>
          <mesh position={[0.24, 0.27, 0.02]}>
            <sphereGeometry args={[0.036, 16, 12]} />
            <Soft map={tex.body} weave={tex.weave} sheen="#dfe6f2" />
          </mesh>
        </group>
      </group>

      {/* head */}
      <group ref={head} position={[0, 0.36, 0.01]} scale={1.16}>
        <mesh position={[0, 0.07, 0]} scale={[1.14, 0.97, 1]} rotation-y={-Math.PI / 2} castShadow>
          <sphereGeometry args={[0.17, 48, 32]} />
          <Soft map={tex.head} weave={tex.weave} sheen="#e4ebf6" />
        </mesh>
        {[-1, 1].map((s, i) => (
          <group key={s} position={[s * 0.105, 0.215, -0.01]} rotation-z={-s * 0.32}>
            <mesh ref={(el) => void (el && (ears.current[i] = el))} castShadow>
              <coneGeometry args={[0.068, 0.13, 24]} />
              <Soft map={tex.body} weave={tex.weave} sheen="#e4ebf6" />
              <mesh position={[0, -0.008, 0.028]} scale={[0.68, 0.8, 0.5]}>
                <coneGeometry args={[0.068, 0.13, 24]} />
                <meshPhysicalMaterial color="#c9a2a8" roughness={0.8} sheen={1} sheenColor="#ffe0e0" />
              </mesh>
            </mesh>
          </group>
        ))}
        {/* eyes: big golden-yellow irises, round pupils, glossy */}
        {[-1, 1].map((s, i) => (
          <group key={s} position={[s * 0.066, 0.075, 0.148]} ref={(el) => void (el && (eyes.current[i] = el))}>
            <mesh scale={[1, 1.04, 0.72]}>
              <sphereGeometry args={[0.043, 32, 24]} />
              <meshPhysicalMaterial color="#f4efe2" roughness={0.1} clearcoat={1} clearcoatRoughness={0.05} />
            </mesh>
            <mesh position={[0, -0.002, 0.016]} scale={[1, 1.04, 0.45]}>
              <sphereGeometry args={[0.034, 32, 20]} />
              <meshPhysicalMaterial color="#e2b42e" roughness={0.12} clearcoat={1} clearcoatRoughness={0.04} />
            </mesh>
            <mesh position={[0, -0.002, 0.025]} scale={[1, 1.04, 0.45]}>
              <sphereGeometry args={[0.019, 24, 16]} />
              <meshPhysicalMaterial color="#0f0f12" roughness={0.1} clearcoat={1} clearcoatRoughness={0.03} />
            </mesh>
            <mesh position={[0.013, 0.016, 0.032]}>
              <sphereGeometry args={[0.011, 12, 8]} />
              <meshBasicMaterial color="#ffffff" />
            </mesh>
          </group>
        ))}
        {/* safety goggles: gold rims over dark frames, clear lenses, and a strap round the head */}
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.068, 0.076, 0.176]}>
            <mesh>
              <torusGeometry args={[0.054, 0.009, 14, 48]} />
              {gold}
            </mesh>
            <mesh position={[0, 0, -0.006]}>
              <torusGeometry args={[0.058, 0.007, 10, 48]} />
              <meshStandardMaterial color="#34373e" roughness={0.45} />
            </mesh>
            <mesh>
              <circleGeometry args={[0.05, 40]} />
              <meshPhysicalMaterial color="#ffffff" roughness={0.02} transparent opacity={0.16} clearcoat={1} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 0.082, 0.18]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.008, 0.008, 0.034, 10]} />
          {gold}
        </mesh>
        <mesh position={[0, 0.076, 0.0]} rotation-x={Math.PI / 2} scale={[1.12, 0.98, 1]}>
          <torusGeometry args={[0.17, 0.008, 8, 64]} />
          <meshStandardMaterial color="#34373e" roughness={0.6} />
        </mesh>
        {/* nose, mouth, whiskers */}
        <mesh position={[0, 0.036, 0.168]} scale={[1.3, 0.85, 1]}>
          <sphereGeometry args={[0.014, 16, 12]} />
          <meshPhysicalMaterial color="#b98a95" roughness={0.4} clearcoat={0.6} />
        </mesh>
        <mesh ref={mouth} position={[0, 0.012, 0.162]}>
          <tubeGeometry args={[mouthCurve, 24, 0.0032, 6, false]} />
          <meshBasicMaterial color="#3a3238" />
        </mesh>
        {/* the open mouth while she speaks: a dark opening with a tongue; it opens and rounds with each sound */}
        <group ref={lips} position={[0, 0.0, 0.158]} visible={false}>
          <mesh scale={[1, 1, 0.45]}>
            <sphereGeometry args={[0.022, 24, 16]} />
            <meshStandardMaterial color="#2a1a20" roughness={0.6} />
          </mesh>
          <mesh position={[0, -0.009, 0.004]} scale={[1, 0.5, 0.5]}>
            <sphereGeometry args={[0.015, 16, 12]} />
            <meshStandardMaterial color="#d9737f" roughness={0.5} />
          </mesh>
        </group>
        {whiskers.map((pts, i) => (
          <Line key={i} points={pts.map((p) => p.clone().sub(new THREE.Vector3(0, 0.36, 0.01)))} color="#ffffff" lineWidth={1.1} transparent opacity={0.85} />
        ))}
      </group>
    </group>
  )
}

// --- Dr. Toby, the real 3D model -----------------------------------------------------------------------
// Made with Tripo from the team's own picture of Dr. Toby (frontend/_dr_toby/), simplified for the web
// (public/models/dr-toby.glb, about 1 unit tall, feet at the origin, facing +z), then rigged in Blender with a
// skeleton his narration drives live: nods on the loud syllables, pencil gestures at the start of each
// phrase, glances, ear flicks, breathing and a tail that waves. The model is a sculpt with no mouth to animate,
// so he talks with his head, hands and ears, and the voice and captions carry the words.

const TOBY_URL = '/models/dr-toby.glb'

class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

// His skeleton (made for RealSim in Blender: spine, neck, head, ears, both arms, legs and a three-part tail).
// Bone names as three.js reads them (the dots in "ear.L" are dropped).
const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'earL', 'earR', 'upperarmR', 'forearmR', 'handR', 'upperarmL', 'forearmL', 'tail1', 'tail2', 'tail3'] as const
type BoneName = (typeof BONES)[number]
type Turn = [number, number, number] // degrees about his own axes: x = his left, y = up, z = forward

const ZERO: Turn = [0, 0, 0]
const D2R = Math.PI / 180

/** Spring a value towards a goal at a rate that doesn't depend on the frame rate. */
function ease(cur: number, goal: number, rate: number, dt: number) {
  return cur + (goal - cur) * (1 - Math.exp(-rate * dt))
}

/** The three gestures he makes with the pencil hand while he explains: a small present, an open offer, a lift. */
const GESTURES: { upper: Turn; fore: Turn; hand: Turn }[] = [
  { upper: [-4, 0, -8], fore: [-8, -30, 0], hand: [0, -12, 0] },
  { upper: [-8, 0, -12], fore: [-14, -42, 0], hand: [-6, -18, 0] },
  { upper: [-6, 0, -6], fore: [-22, -18, 0], hand: [-12, -6, 0] },
]

function Toby({ pose }: { pose: LunaPose }) {
  const { scene } = useGLTF(TOBY_URL, false, true)
  const { obj, rig } = useMemo(() => {
    const c = cloneSkinned(scene)
    c.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
        m.frustumCulled = false // skinned: his bounds move with the bones
        // fur and cotton, not metal: the generated roughness/metal map makes him look like shiny plastic
        const mat = (m.material as THREE.MeshStandardMaterial).clone()
        mat.metalnessMap = null
        mat.roughnessMap = null
        mat.metalness = 0
        mat.roughness = 0.82
        mat.envMapIntensity = 0.9
        m.material = mat
      }
    })
    c.updateMatrixWorld(true)
    // each bone's rest pose, and its rest orientation in his own space, so a turn about "his" axes
    // can be written into the bone's local rotation whatever way Blender pointed the bone
    const rig = {} as Record<BoneName, { bone: THREE.Bone; rest: THREE.Quaternion; world: THREE.Quaternion; now: Turn }>
    const inv = new THREE.Matrix4().copy(c.matrixWorld).invert()
    for (const n of BONES) {
      const bone = c.getObjectByName(n) as THREE.Bone | undefined
      if (!bone) continue
      const world = new THREE.Quaternion()
      new THREE.Matrix4().multiplyMatrices(inv, bone.matrixWorld).decompose(new THREE.Vector3(), world, new THREE.Vector3())
      rig[n] = { bone, rest: bone.quaternion.clone(), world, now: [0, 0, 0] }
    }
    return { obj: c, rig }
  }, [scene])

  // what he is doing right now
  const act = useRef({ gesture: -1, gestureUntil: 0, quietSince: 0, nextGesture: 0, ear: 0, earUntil: 0, nextEar: 2, look: [0, 0] as [number, number], nextLook: 0 })
  const q = useMemo(() => new THREE.Quaternion(), [])
  const e = useMemo(() => new THREE.Euler(), [])

  const set = (n: BoneName, goal: Turn, rate: number, dt: number) => {
    const b = rig[n]
    if (!b) return
    for (let i = 0; i < 3; i++) b.now[i] = ease(b.now[i], goal[i], rate, dt)
    e.set(b.now[0] * D2R, b.now[1] * D2R, b.now[2] * D2R, 'XYZ')
    q.setFromEuler(e)
    // local = rest · world⁻¹ · turn · world
    b.bone.quaternion.copy(b.world).invert().multiply(q).multiply(b.world).premultiply(b.rest)
  }

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime
    const dt = Math.min(delta, 0.1)
    const a = act.current
    const talking = pose.speaking
    const live = talking && voice.active
    // loudness of what he is saying (or a steady stand-in when there is no audio)
    const loud = live ? voice.open : talking ? Math.max(0, Math.sin(t * 10.5)) * 0.6 : 0

    // a pause, then sound again, is the start of a new phrase: that's when he gestures
    if (loud < 0.08) {
      if (!a.quietSince) a.quietSince = t
    } else {
      if (talking && a.quietSince && t - a.quietSince > 0.28 && t > a.nextGesture) {
        a.gesture = (a.gesture + 1 + Math.floor(Math.random() * 2)) % GESTURES.length
        a.gestureUntil = t + 1.1 + Math.random() * 0.9
        a.nextGesture = t + 1.8 + Math.random() * 1.6
      }
      a.quietSince = 0
    }
    // without the voice there are no real pauses to listen for, so he gestures on a gentle rhythm instead
    if (talking && !live && t > a.nextGesture) {
      a.gesture = (a.gesture + 1) % GESTURES.length
      a.gestureUntil = t + 1.4
      a.nextGesture = t + 3 + Math.random() * 1.5
    }
    if (!talking || t > a.gestureUntil) a.gesture = pose.pointing ? 1 : -1
    // now and then he glances about, and flicks an ear
    if (t > a.nextLook) {
      a.look = talking ? [(Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6] : [(Math.random() - 0.5) * 26, (Math.random() - 0.5) * 8]
      a.nextLook = t + (talking ? 1.2 : 2.2) + Math.random() * 2.5
    }
    if (t > a.nextEar) {
      a.ear = Math.random() < 0.5 ? 1 : 2
      a.earUntil = t + 0.22
      a.nextEar = t + 2.5 + Math.random() * 5
    }
    if (t > a.earUntil) a.ear = 0

    const breathe = Math.sin(t * 1.7)
    const sway = Math.sin(t * 0.43)
    // body: breathing and a slow weight shift; a little lean in while he talks
    set('hips', [0, sway * 3, sway * 1.2], 4, dt)
    set('spine', [breathe * 0.8 + (talking ? 2 : 0), sway * 2, 0], 4, dt)
    set('chest', [breathe * 1.4 + (talking ? 1.5 : 0), sway * 3 + (a.gesture >= 0 ? 4 : 0), 0], 4, dt)
    // head: follows his glances, nods on the loud syllables, tilts as he talks
    const nod = talking ? loud * 12 + Math.sin(t * 2.3) * 2.5 : 0
    const tilt = talking ? Math.sin(t * 1.3) * 6 : Math.sin(t * 0.5) * 3
    set('neck', [nod * 0.3, a.look[0] * 0.35, tilt * 0.3], 6, dt)
    set('head', [nod + a.look[1], a.look[0] * 0.65, tilt], talking ? 9 : 4, dt)
    // ears: a quick flick, and they perk up a touch while he talks
    const perk = talking ? 4 : 0
    set('earL', a.ear === 1 ? [0, 0, -22] : [perk, 0, Math.sin(t * 0.9) * 2], a.ear === 1 ? 30 : 8, dt)
    set('earR', a.ear === 2 ? [0, 0, 22] : [perk, 0, -Math.sin(t * 0.9 + 1) * 2], a.ear === 2 ? 30 : 8, dt)
    // pencil hand: rests, or makes one of his explaining gestures
    const g = a.gesture >= 0 ? GESTURES[a.gesture] : null
    const bob = g ? Math.sin(t * 5.2) * loud * 4 : 0
    set('upperarmR', g ? g.upper : ZERO, 5, dt)
    set('forearmR', g ? [g.fore[0] - bob, g.fore[1], g.fore[2]] : [breathe * 1.2, 0, 0], 5, dt)
    set('handR', g ? g.hand : ZERO, 6, dt)
    // the other paw stays on his belly, moving only with his breath
    set('upperarmL', [0, 0, breathe * 1.2], 4, dt)
    set('forearmL', ZERO, 4, dt)
    // tail: a slow wave, travelling to the tip
    set('tail1', [0, Math.sin(t * 1.1) * 8, 0], 6, dt)
    set('tail2', [0, Math.sin(t * 1.1 - 0.7) * 12, Math.sin(t * 0.8) * 4], 6, dt)
    set('tail3', [Math.sin(t * 1.3) * 6, Math.sin(t * 1.1 - 1.4) * 16, 0], 6, dt)

  })
  return <primitive object={obj} />
}

useGLTF.preload(TOBY_URL, false, true)

/** Dr. Toby, in model units (about 1.3 tall): the real model, with the drawn stand-in while it loads. */
export function LunaModel({ pose }: { pose: LunaPose }) {
  const tex = useTextures()
  const standIn = (
    <>
      <group position={[0.12, -0.42, 0.2]} rotation-y={-0.25}>
        <Books />
      </group>
      <group position={[0.12, -0.42, 0.2]} rotation-y={-0.25} scale={1.32}>
        <Cat tex={tex} pose={pose} />
      </group>
    </>
  )
  return (
    <group>
      <ModelBoundary fallback={standIn}>
        <Suspense fallback={standIn}>
          <group position={[0.12, -0.69, 0.2]} rotation-y={-0.25} scale={1.32}>
            <Toby pose={pose} />
          </group>
        </Suspense>
      </ModelBoundary>
    </group>
  )
}

// --- Luna in a lab scene (replaces the old guide light) ---------------------------------------------

export function LunaTutor({ scene, poses, buddy, size }: { scene: SceneGraph; poses: Poses; buddy: BuddyState; size: number }) {
  const root = useRef<THREE.Group>(null)
  const paw = useRef<THREE.Group>(null)
  const { camera } = useThree()
  const pos = useMemo(() => new THREE.Vector3(), [])
  const goal = useMemo(() => new THREE.Vector3(), [])
  const tgt = useMemo(() => new THREE.Vector3(), [])
  const placed = useRef(false)
  const pose = useRef<LunaPose>({ speaking: false, pointing: false }).current
  const [b0, b1] = scene.visual.bounds
  const rest = useMemo(() => new THREE.Vector3(b0[0] - size * 0.08, Math.max(b1[1] * 0.42, size * 0.22), size * 0.3), [b0, b1, size])
  const trace = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
    const l = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: MOTION_COLORS.buddy, dashSize: size * 0.02, gapSize: size * 0.012, transparent: true, opacity: 0, depthTest: false, toneMapped: false }))
    l.renderOrder = 12
    return l
  }, [size])
  const scale = size * 0.22

  useFrame(({ clock }, dt) => {
    if (!root.current) return
    const t = clock.elapsedTime
    const hasTarget = buddy.active && targetPoint(scene, poses, buddy.target, tgt)
    if (hasTarget) goal.copy(tgt).add(new THREE.Vector3(-size * 0.3, size * 0.16, size * 0.18))
    else goal.copy(rest)
    goal.y += Math.sin(t * 1.1) * size * 0.012 // a gentle float
    if (!placed.current) {
      pos.copy(goal)
      placed.current = true
    }
    pos.lerp(goal, 1 - Math.exp(-dt * 2.6))
    root.current.position.copy(pos)
    // turn to face the camera, leaning slightly towards what she's explaining
    const yaw = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z)
    root.current.rotation.y = yaw + (hasTarget ? 0.25 : 0)
    root.current.rotation.z = Math.sin(t * 0.8) * 0.03
    pose.speaking = buddy.speaking
    pose.pointing = !!hasTarget && (buddy.mode === 'point' || buddy.mode === 'trace' || buddy.mode === 'construct')
    // a dashed line from her paw to what she's pointing at
    const a = trace.geometry.getAttribute('position') as THREE.BufferAttribute
    const p = paw.current ? paw.current.getWorldPosition(new THREE.Vector3()) : pos
    a.setXYZ(0, p.x, p.y, p.z)
    a.setXYZ(1, tgt.x, tgt.y, tgt.z)
    a.needsUpdate = true
    trace.geometry.computeBoundingSphere()
    trace.computeLineDistances()
    ;(trace.material as THREE.LineDashedMaterial).opacity = pose.pointing ? 0.75 : 0
    trace.visible = pose.pointing
  })

  return (
    <>
      <group ref={root} scale={scale}>
        <LunaModel pose={pose} />
        <group ref={paw} position={[0.32, -0.02, 0.2]} />
      </group>
      <primitive object={trace} />
    </>
  )
}
