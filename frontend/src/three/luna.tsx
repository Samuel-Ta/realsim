// Luna, RealSim's tutor: a patchwork plush cat in starry overalls, sitting on a felt crescent moon.
// An original character, built here from primitives and drawn textures (no external artwork).
// She is presentation only: she breathes, blinks, sways her tail, nods while she speaks and points at
// what a lesson is about. She reads the scene; she never changes it.

import { Line } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { SceneGraph } from '../scene/SceneGraph'
import { targetPoint } from './buddy'
import { MOTION_COLORS } from './config/palettes'
import type { BuddyState, Poses } from './view'

// --- drawn textures (canvas): felt, patchwork, stitches ------------------------------------------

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

/** Felt fibres: fine speckle so flat colours read as fabric. */
function felt(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, alpha = 0.06) {
  for (let i = 0; i < (w * h) / 18; i++) {
    g.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1)
  }
}

function plaid(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, base: string, line: string, step = 14) {
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()
  g.fillStyle = base
  g.fillRect(x, y, w, h)
  g.fillStyle = line
  for (let i = x; i < x + w; i += step) g.fillRect(i, y, step / 3, h)
  for (let j = y; j < y + h; j += step) g.fillRect(x, j, w, step / 3)
  g.restore()
}

function stars(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, colour: string, n: number, r: () => number, size = 5) {
  g.fillStyle = colour
  for (let i = 0; i < n; i++) star(g, x + r() * w, y + r() * h, size * (0.7 + r() * 0.6))
}

function star(g: CanvasRenderingContext2D, cx: number, cy: number, R: number) {
  g.beginPath()
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    const rr = k % 2 ? R * 0.45 : R
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)
  }
  g.closePath()
  g.fill()
}

/** Running stitches along a path (tan thread). */
function stitches(g: CanvasRenderingContext2D, pts: [number, number][], colour = '#c9a063', width = 3) {
  g.save()
  g.strokeStyle = colour
  g.lineWidth = width
  g.lineCap = 'round'
  g.setLineDash([9, 7])
  g.beginPath()
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.stroke()
  g.restore()
}

function useTextures() {
  return useMemo(() => {
    const W = 1024
    const H = 512
    // the head: cream face (front is the middle of the map), grey patches over the crown and sides
    const head = canvas(W, H, (g, r) => {
      g.fillStyle = '#efe4d2'
      g.fillRect(0, 0, W, H)
      plaid(g, 0, 0, 300, 230, '#8b8d97', '#a3a5ae', 16)
      stars(g, 640, 0, 384, 200, '#f3efe6', 26, r, 6)
      g.fillStyle = '#7f818c'
      g.fillRect(620, 0, 404, 205)
      stars(g, 640, 10, 360, 190, '#f1ece2', 28, r, 6)
      plaid(g, 760, 200, 264, 180, '#9a9ca6', '#b9bbc3', 14)
      plaid(g, 0, 300, 200, 212, '#9a9ca6', '#b9bbc3', 14)
      g.fillStyle = '#8b8d97'
      g.fillRect(330, 0, 140, 120) // a grey patch over the forehead
      felt(g, W, H, r)
      stitches(g, [[300, 0], [300, 230], [0, 230]])
      stitches(g, [[620, 0], [620, 205], [1024, 205]])
      stitches(g, [[760, 205], [760, 380], [1024, 380]])
      stitches(g, [[0, 300], [200, 300], [200, 512]])
      stitches(g, [[330, 0], [330, 120], [470, 120], [470, 0]])
      stitches(g, [[512, 0], [512, 512]], '#c9a063', 2.5) // the seam down the middle of the face
    }, 7)
    // the overalls: cobalt with tiny gold stars and light-blue plaid patches
    const overalls = canvas(512, 512, (g, r) => {
      g.fillStyle = '#2c49b8'
      g.fillRect(0, 0, 512, 512)
      plaid(g, 300, 280, 212, 232, '#8fb0ea', '#b9cdf2', 16)
      plaid(g, 0, 0, 160, 170, '#3d5cc9', '#5d78d8', 12)
      stars(g, 0, 0, 512, 512, '#f4c84a', 46, r, 7)
      felt(g, 512, 512, r, 0.07)
      stitches(g, [[300, 512], [300, 280], [512, 280]])
      stitches(g, [[0, 170], [160, 170], [160, 0]])
    }, 11)
    // the arms and paws: cream with a plaid sleeve
    const sleeve = canvas(256, 256, (g, r) => {
      plaid(g, 0, 0, 256, 256, '#2f52c4', '#7f9be3', 18)
      felt(g, 256, 256, r)
    }, 5)
    const tail = canvas(512, 128, (g, r) => {
      for (let i = 0; i < 4; i++) {
        if (i % 2) plaid(g, i * 128, 0, 128, 128, '#8b8d97', '#b2b4bc', 14)
        else {
          g.fillStyle = i ? '#efe4d2' : '#7f818c'
          g.fillRect(i * 128, 0, 128, 128)
          if (!i) stars(g, 0, 0, 128, 128, '#f1ece2', 6, r, 5)
        }
        stitches(g, [[i * 128, 0], [i * 128, 128]])
      }
      felt(g, 512, 128, r)
    }, 9)
    // the moon: golden felt with stitched constellations
    const moon = canvas(1024, 1024, (g, r) => {
      g.fillStyle = '#efbb34'
      g.fillRect(0, 0, 1024, 1024)
      felt(g, 1024, 1024, r, 0.08)
      g.strokeStyle = 'rgba(255, 240, 200, 0.75)'
      g.lineWidth = 3
      g.setLineDash([6, 8])
      for (let k = 0; k < 4; k++) {
        g.beginPath()
        let x = 150 + r() * 700
        let y = 150 + r() * 700
        g.moveTo(x, y)
        for (let i = 0; i < 4; i++) {
          x += (r() - 0.5) * 220
          y += (r() - 0.5) * 220
          g.lineTo(x, y)
        }
        g.stroke()
      }
      g.setLineDash([])
      g.fillStyle = 'rgba(255, 246, 220, 0.9)'
      for (let i = 0; i < 70; i++) {
        g.beginPath()
        g.arc(r() * 1024, r() * 1024, 2 + r() * 3, 0, Math.PI * 2)
        g.fill()
      }
    }, 13)
    moon.wrapS = moon.wrapT = THREE.RepeatWrapping
    moon.repeat.set(1.6, 1.6)
    // a shared fabric weave for bump
    const weave = canvas(128, 128, (g, r) => {
      g.fillStyle = '#808080'
      g.fillRect(0, 0, 128, 128)
      for (let y = 0; y < 128; y += 4) for (let x = 0; x < 128; x += 4) {
        g.fillStyle = (x + y) % 8 ? '#9a9a9a' : '#666'
        g.fillRect(x, y, 3, 3)
      }
      felt(g, 128, 128, r, 0.2)
    }, 17)
    weave.colorSpace = THREE.NoColorSpace
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping
    weave.repeat.set(8, 8)
    return { head, overalls, sleeve, tail, moon, weave }
  }, [])
}

// --- the model -------------------------------------------------------------------------------------

type Tex = ReturnType<typeof useTextures>

function Felt({ map, color = '#ffffff', weave, sheen = '#ffffff', bump = 0.004 }: { map?: THREE.Texture; color?: string; weave: THREE.Texture; sheen?: string; bump?: number }) {
  return <meshPhysicalMaterial map={map} color={color} roughness={0.9} metalness={0} sheen={1} sheenRoughness={0.45} sheenColor={sheen} bumpMap={weave} bumpScale={bump} />
}

function crescentShape() {
  const s = new THREE.Shape()
  const R = 0.62
  s.absarc(0, 0, R, Math.PI * 0.3, Math.PI * 1.7, false)
  // the inner arc, offset to carve the crescent
  const r = 0.5
  const cx = 0.26
  const cy = 0.05
  const a0 = Math.atan2(R * Math.sin(Math.PI * 1.7) - cy, R * Math.cos(Math.PI * 1.7) - cx)
  const a1 = Math.atan2(R * Math.sin(Math.PI * 0.3) - cy, R * Math.cos(Math.PI * 0.3) - cx)
  s.absarc(cx, cy, r, a0, a1, true)
  return s
}

function Moon({ tex }: { tex: Tex }) {
  const { geo, rim } = useMemo(() => {
    const shape = crescentShape()
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 6, curveSegments: 64 })
    geo.translate(0, 0, -0.08)
    const rim = shape.getSpacedPoints(160).map((p) => new THREE.Vector3(p.x * 1.0, p.y * 1.0, 0.152))
    return { geo, rim }
  }, [])
  const starShape = useMemo(() => {
    const s = new THREE.Shape()
    for (let k = 0; k < 10; k++) {
      const a = Math.PI / 2 + (k * Math.PI) / 5
      const rr = k % 2 ? 0.032 : 0.075
      if (k) s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
      else s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr)
    }
    return new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3 })
  }, [])
  const starsAt: [number, number, number][] = [
    [-0.42, 0.22, 1],
    [-0.5, -0.08, 0.8],
    [-0.36, -0.36, 1.1],
    [-0.08, -0.52, 0.75],
    [-0.2, 0.46, 0.7],
  ]
  return (
    <group>
      <mesh geometry={geo} castShadow receiveShadow>
        <Felt map={tex.moon} weave={tex.weave} sheen="#fff1b8" bump={0.006} />
      </mesh>
      <Line points={rim} color="#fff3cf" lineWidth={1.6} dashed dashSize={0.025} gapSize={0.02} transparent opacity={0.9} />
      {starsAt.map(([x, y, s], i) => (
        <mesh key={i} geometry={starShape} position={[x, y, 0.155]} scale={s} rotation-z={i * 0.4}>
          <Felt color="#f6ecd6" weave={tex.weave} sheen="#ffffff" />
        </mesh>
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
  const tail = useRef<THREE.Group>(null)
  const armR = useRef<THREE.Group>(null)
  const ears = useRef<THREE.Mesh[]>([])
  const blink = useRef({ next: 2.5, until: 0 })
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
    if (mouth.current) mouth.current.scale.set(1, 1 + talk * (0.6 + 0.6 * Math.abs(Math.sin(t * 11))), 1)
    if (tail.current) tail.current.rotation.y = Math.sin(t * 1.1) * 0.35
    ears.current.forEach((e, i) => e && (e.rotation.x = Math.max(0, Math.sin(t * 0.9 + i * 2.1) - 0.93) * 3))
    if (armR.current) {
      // the right paw rests on her cheek (thinking); it reaches out when she points
      const target = pose.pointing ? -1.9 : -2.55
      armR.current.rotation.z += (target - armR.current.rotation.z) * 0.08
    }
  })

  const cream = <Felt color="#f2e8d8" weave={tex.weave} />
  return (
    <group>
      {/* body: overalls */}
      <group ref={body}>
        <mesh position={[0, 0.17, 0]} castShadow>
          <capsuleGeometry args={[0.13, 0.12, 8, 24]} />
          <Felt map={tex.overalls} weave={tex.weave} sheen="#9fb4ff" />
        </mesh>
        {/* bib pocket with a golden crescent */}
        <mesh position={[0, 0.2, 0.124]} rotation-x={-0.12}>
          <boxGeometry args={[0.11, 0.09, 0.012]} />
          <Felt map={tex.overalls} weave={tex.weave} />
        </mesh>
        <mesh position={[0.008, 0.2, 0.134]} rotation-z={0.4}>
          <torusGeometry args={[0.024, 0.008, 8, 24, Math.PI * 1.3]} />
          <meshStandardMaterial color="#f2c14a" roughness={0.5} metalness={0.4} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.062, 0.275, 0.115]} rotation-x={Math.PI / 2 - 0.25}>
            <cylinderGeometry args={[0.022, 0.022, 0.012, 20]} />
            <meshStandardMaterial color="#f2c14a" roughness={0.35} metalness={0.5} />
          </mesh>
        ))}
        {/* legs and feet, stretched out over the moon's edge */}
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.07, 0.05, 0.06]} rotation-x={1.25}>
            <mesh position={[0, 0.07, 0]} castShadow>
              <capsuleGeometry args={[0.058, 0.08, 6, 16]} />
              <Felt map={tex.overalls} weave={tex.weave} />
            </mesh>
            <mesh position={[0, 0.17, 0.012]} castShadow scale={[1, 1.15, 0.9]}>
              <sphereGeometry args={[0.062, 24, 16]} />
              {cream}
            </mesh>
          </group>
        ))}
        {/* left arm resting on her lap */}
        <group position={[-0.13, 0.26, 0.02]} rotation-z={-0.35} rotation-x={-0.6}>
          <mesh position={[0, -0.07, 0]} castShadow>
            <capsuleGeometry args={[0.042, 0.1, 6, 16]} />
            <Felt map={tex.sleeve} weave={tex.weave} />
          </mesh>
          <mesh position={[0, -0.15, 0]}>
            <sphereGeometry args={[0.048, 20, 14]} />
            {cream}
          </mesh>
        </group>
        {/* right arm: paw on the cheek, or pointing */}
        <group ref={armR} position={[0.13, 0.27, 0.03]} rotation-z={-2.55} rotation-x={-0.45}>
          <mesh position={[0, -0.07, 0]} castShadow>
            <capsuleGeometry args={[0.042, 0.1, 6, 16]} />
            <Felt map={tex.sleeve} weave={tex.weave} />
          </mesh>
          <mesh position={[0, -0.15, 0]}>
            <sphereGeometry args={[0.05, 20, 14]} />
            {cream}
          </mesh>
        </group>
        {/* tail */}
        <group ref={tail} position={[0.1, 0.06, -0.1]}>
          <mesh castShadow>
            <tubeGeometry args={[tailCurve, 32, 0.035, 12, false]} />
            <Felt map={tex.tail} weave={tex.weave} />
          </mesh>
          <mesh position={[0.24, 0.27, 0.02]}>
            <sphereGeometry args={[0.036, 16, 12]} />
            <Felt color="#8b8d97" weave={tex.weave} />
          </mesh>
        </group>
      </group>

      {/* head */}
      <group ref={head} position={[0, 0.36, 0.01]} scale={1.16}>
        <mesh position={[0, 0.07, 0]} scale={[1.14, 0.97, 1]} rotation-y={-Math.PI / 2} castShadow>
          <sphereGeometry args={[0.17, 48, 32]} />
          <Felt map={tex.head} weave={tex.weave} />
        </mesh>
        {[-1, 1].map((s, i) => (
          <group key={s} position={[s * 0.105, 0.215, -0.01]} rotation-z={-s * 0.32}>
            <mesh ref={(el) => void (el && (ears.current[i] = el))} castShadow>
              <coneGeometry args={[0.068, 0.13, 24]} />
              <Felt color="#868893" weave={tex.weave} />
              <mesh position={[0, -0.008, 0.028]} scale={[0.68, 0.8, 0.5]}>
                <coneGeometry args={[0.068, 0.13, 24]} />
                <Felt color="#f2a7a6" weave={tex.weave} sheen="#ffe0e0" />
              </mesh>
            </mesh>
          </group>
        ))}
        {/* eyes: glossy, with highlights */}
        {[-1, 1].map((s, i) => (
          <group key={s} position={[s * 0.066, 0.075, 0.148]} ref={(el) => void (el && (eyes.current[i] = el))}>
            <mesh scale={[1, 1.08, 0.72]}>
              <sphereGeometry args={[0.041, 32, 24]} />
              <meshPhysicalMaterial color="#2a2733" roughness={0.08} clearcoat={1} clearcoatRoughness={0.05} />
            </mesh>
            {/* a soft violet-grey iris and a dark pupil under the gloss */}
            <mesh position={[0, -0.002, 0.016]} scale={[1, 1.06, 0.45]}>
              <sphereGeometry args={[0.031, 32, 20]} />
              <meshPhysicalMaterial color="#77738f" roughness={0.15} clearcoat={1} clearcoatRoughness={0.04} />
            </mesh>
            <mesh position={[0, -0.002, 0.024]} scale={[1, 1.06, 0.45]}>
              <sphereGeometry args={[0.02, 24, 16]} />
              <meshPhysicalMaterial color="#141218" roughness={0.1} clearcoat={1} clearcoatRoughness={0.03} />
            </mesh>
            <mesh position={[0.013, 0.016, 0.03]}>
              <sphereGeometry args={[0.012, 12, 8]} />
              <meshBasicMaterial color="#ffffff" />
            </mesh>
            <mesh position={[-0.012, -0.014, 0.031]}>
              <sphereGeometry args={[0.0055, 8, 6]} />
              <meshBasicMaterial color="#e3def0" />
            </mesh>
          </group>
        ))}
        {/* cheeks, nose, mouth, whiskers */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.112, 0.022, 0.13]} scale={[1, 0.8, 0.35]}>
            <sphereGeometry args={[0.032, 16, 12]} />
            <meshStandardMaterial color="#f4a0a4" roughness={0.9} transparent opacity={0.75} />
          </mesh>
        ))}
        <mesh position={[0, 0.036, 0.168]} scale={[1.3, 0.85, 1]}>
          <sphereGeometry args={[0.014, 16, 12]} />
          <meshPhysicalMaterial color="#f08f9c" roughness={0.4} clearcoat={0.6} />
        </mesh>
        <mesh ref={mouth} position={[0, 0.012, 0.162]}>
          <tubeGeometry args={[mouthCurve, 24, 0.0032, 6, false]} />
          <meshBasicMaterial color="#4a3128" />
        </mesh>
        {whiskers.map((pts, i) => (
          <Line key={i} points={pts.map((p) => p.clone().sub(new THREE.Vector3(0, 0.36, 0.01)))} color="#ffffff" lineWidth={1.1} transparent opacity={0.85} />
        ))}
      </group>
    </group>
  )
}

/** Luna on her moon, in model units (about 1.4 tall). */
export function LunaModel({ pose }: { pose: LunaPose }) {
  const tex = useTextures()
  return (
    <group>
      <Moon tex={tex} />
      <group position={[0.12, -0.42, 0.2]} rotation-y={-0.25} scale={1.32}>
        <Cat tex={tex} pose={pose} />
      </group>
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
    goal.y += Math.sin(t * 1.1) * size * 0.012 // floating on her moon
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
