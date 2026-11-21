// Short: why a lens turns the world upside down. A candle, a biconvex lens and a white screen on an
// optical bench. Thin-lens physics: f = 10 cm, the flame 30 cm away (u), so 1/v = 1/f − 1/u gives
// v = 15 cm and magnification −v/u = −0.5: the image is upside down and half the size. Every ray from
// the tip of the flame that passes through the lens meets again at the same point on the screen.
// Inside the cut lens each ray bends twice, once at each surface, towards the thicker middle.
// Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { basis, CutPart, materials, type CutState, type P } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const AXIS = 12 // height of the optical axis
const F = 10
const U = 30
const V = (U * F) / (U - F) // 15
const FLAME_H = 3 // flame tip above the axis
const IMG_H = (-V / U) * FLAME_H // −1.5
const LENS_R = 4
const thick = (r: number) => 2 * (0.5 - (r * r) / 40) // biconvex, 1 cm thick in the middle, 0.2 at the rim
const Z = 0
const SIDE = basis([0, 0, -1], [1, 0, 0]) // lathe axis along +x, cut face to the camera

/** Where things are: the explainer's fixed setup, or in the live lab the engine's distances (cm, scaled to fit the bench). */
interface Geo {
  U: number // object distance
  F: number // focal length
  V: number // image distance
  H: number // flame tip above the axis
  IMG: number // image tip (negative: upside down)
}
const geoOf = (live: CutState): Geo =>
  live.liveMode && live.U ? { U: live.U, F: live.F, V: live.V, H: live.H, IMG: live.IMG } : { U, F, V, H: FLAME_H, IMG: IMG_H }

// ---------- objects ----------
function Bench() {
  const m = materials()
  return (
    <group>
      <mesh position={[-6, 1.6, Z]} material={m.steel} castShadow receiveShadow>
        <boxGeometry args={[66, 1.4, 4]} />
      </mesh>
      {[-34, 22].map((x) => (
        <mesh key={x} position={[x, 0.45, Z]} material={m.slate} castShadow receiveShadow>
          <boxGeometry args={[3, 0.9, 10]} />
        </mesh>
      ))}
    </group>
  )
}

function Carriage({ x, top }: { x: number; top: number }) {
  const m = materials()
  return (
    <group position={[x, 0, Z]}>
      <mesh position={[0, 2.7, 0]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[4, 1.4, 5]} />
      </mesh>
      <mesh position={[0, (3.4 + top) / 2, 0]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.35, 0.35, top - 3.4, 16]} />
      </mesh>
      <mesh position={[2.1, 2.7, 0]} rotation-z={Math.PI / 2} material={m.brass} castShadow>
        <cylinderGeometry args={[0.45, 0.45, 0.8, 16]} />
      </mesh>
    </group>
  )
}

const flameShape = (() => {
  // a teardrop, as a lathe profile
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= 20; i++) {
    const t = i / 20
    const r = Math.sin(Math.PI * Math.pow(t, 0.7)) * 0.55 * (1 - t * 0.35)
    pts.push(new THREE.Vector2(Math.max(r, 0.001), t * FLAME_H))
  }
  return new THREE.LatheGeometry(pts, 24)
})()

function Candle({ live }: { live: CutState }) {
  const flame = useRef<THREE.Group>(null)
  const light = useRef<THREE.PointLight>(null)
  const core = useMemo(() => glowMat('#ffd79a', 2.4, 0.95), [])
  const halo = useMemo(() => glowMat('#ff9a3c', 1.2, 0.35), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (flame.current) {
      flame.current.scale.set(1 + Math.sin(t * 13) * 0.04, 1 + Math.sin(t * 9.3) * 0.06, 1)
      flame.current.rotation.z = Math.sin(t * 5.1) * 0.04
    }
    if (light.current) light.current.intensity = 26 * (1 + Math.sin(t * 17) * 0.06) * (0.6 + 0.4 * (live.dim ?? 1))
  })
  const wax = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#f4efe6', roughness: 0.55, sheen: 0.4, transmission: 0.0 }), [])
  const g = geoOf(live)
  const k = g.H / FLAME_H // the flame drawn to the object height
  return (
    <group position={[-g.U, 0, Z]}>
      <Carriage x={0} top={4.2} />
      <mesh position={[0, 4.4, 0]} material={materials().brass} castShadow>
        <cylinderGeometry args={[1.7, 1.4, 0.5, 32]} />
      </mesh>
      <mesh position={[0, 4.6 + (AXIS - 0.35 - 4.6) / 2, 0]} material={wax} castShadow>
        <cylinderGeometry args={[0.95, 0.95, AXIS - 0.35 - 4.6, 32]} />
      </mesh>
      <mesh position={[0, AXIS - 0.15, 0]}>
        <cylinderGeometry args={[0.05, 0.05, 0.5, 6]} />
        <meshStandardMaterial color="#1b1612" />
      </mesh>
      <group position={[0, AXIS, 0]} scale={k}>
        <group ref={flame}>
          <mesh geometry={flameShape} material={core} />
          <mesh geometry={flameShape} material={halo} scale={[1.7, 1.15, 1.7]} position-y={-0.2} />
        </group>
      </group>
      <pointLight ref={light} position={[0, AXIS + 1.4, 1]} color="#ffb060" intensity={26} distance={0} decay={2} />
    </group>
  )
}

function Lens({ live }: { live: CutState }) {
  const m = materials()
  const poly = useMemo<P[]>(() => {
    const top: P[] = []
    const bottom: P[] = []
    for (let i = 0; i <= 24; i++) {
      const r = (i / 24) * LENS_R
      top.push([r, thick(r) / 2])
      bottom.push([r, -thick(r) / 2])
    }
    return [...bottom, ...top.reverse()]
  }, [])
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#e9fbf6', roughness: 0.02, transparent: true, opacity: 0.42, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.4, side: THREE.DoubleSide, depthWrite: false }), [])
  return (
    <group>
      <Carriage x={0} top={AXIS - LENS_R - 0.4} />
      <group position={[0, AXIS, Z]} quaternion={SIDE}>
        <CutPart poly={poly} mat={glass} live={live} cut="cutLens" slide={7} segments={96} round={0} cast={false} />
      </group>
      {/* the mount: a dark ring, cut with the lens */}
      <group position={[0, AXIS, Z]} quaternion={SIDE}>
        <CutPart poly={[[LENS_R, -0.35], [LENS_R + 0.55, -0.35], [LENS_R + 0.55, 0.35], [LENS_R, 0.35]] as P[]} mat={m.slate} live={live} cut="cutLens" slide={7} />
      </group>
    </group>
  )
}

function Screen({ live }: { live: CutState }) {
  const img = useRef<THREE.Group>(null)
  const core = useMemo(() => glowMat('#ffcf8a', 1.6, 0), [])
  useFrame(() => {
    const k = live.image ?? 0
    core.opacity = k * 0.95
    if (img.current) img.current.visible = k > 0.01
  })
  const g = geoOf(live)
  const size = Math.abs(g.IMG) / FLAME_H // the image's size against the drawn flame (0.5 in the explainer)
  return (
    <group position={[g.V, 0, Z]}>
      <Carriage x={0} top={AXIS - 5} />
      <mesh position={[0.3, AXIS, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.4, 11, 11]} />
        <meshStandardMaterial color="#f6f3ee" roughness={0.95} />
      </mesh>
      {/* the image: the flame, upside down and half the size */}
      <group ref={img} position={[0.07, AXIS, 0]} rotation-z={g.IMG < 0 ? Math.PI : 0} scale={[size, size, size]}>
        <mesh geometry={flameShape} material={core} rotation-y={Math.PI / 2} scale={[1, 1, 0.02]} />
      </group>
    </group>
  )
}

// ---------- light ----------
interface Ray {
  pts: THREE.Vector3[]
  delay: number
}

/** A ray from the tip of the flame through the lens at height h, bending twice inside it. */
function rayThrough(h: number, delay: number, g: Geo): Ray {
  const src = new THREE.Vector3(-g.U, AXIS + g.H, Z + 0.02)
  const dst = new THREE.Vector3(g.V, AXIS + g.IMG, Z + 0.02)
  const s1 = (h - src.y) / g.U
  const s2 = (dst.y - h) / g.V
  const t = thick(Math.abs(h - AXIS))
  const front = new THREE.Vector3(-t / 2, h - (s1 * t) / 2, Z + 0.02)
  const back = new THREE.Vector3(t / 2, h + (s2 * t) / 2, Z + 0.02)
  return { pts: [src, front, back, dst], delay }
}

function Beam({ ray, live, mat, r = 0.05 }: { ray: Ray; live: CutState; mat: THREE.Material; r?: number }) {
  const segs = useMemo(() => {
    const out: { a: THREE.Vector3; b: THREE.Vector3; at: number; len: number }[] = []
    let at = 0
    for (let i = 0; i < ray.pts.length - 1; i++) {
      const len = ray.pts[i].distanceTo(ray.pts[i + 1])
      out.push({ a: ray.pts[i], b: ray.pts[i + 1], at, len })
      at += len
    }
    return { out, total: at }
  }, [ray])
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  useFrame(() => {
    const p = THREE.MathUtils.clamp(((live.rays ?? 0) - ray.delay) / 0.55, 0, 1)
    const reach = p * segs.total
    segs.out.forEach((s, i) => {
      const m = refs.current[i]
      if (!m) return
      const k = THREE.MathUtils.clamp((reach - s.at) / s.len, 0, 1)
      m.visible = k > 0.001
      const end = s.a.clone().lerp(s.b, k)
      m.position.copy(s.a).lerp(end, 0.5)
      m.quaternion.setFromUnitVectors(up, s.b.clone().sub(s.a).normalize())
      m.scale.set(1, Math.max(1e-4, s.len * k), 1)
    })
  })
  return (
    <>
      {segs.out.map((_, i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} material={mat}>
          <cylinderGeometry args={[r, r, 1, 8, 1, true]} />
        </mesh>
      ))}
    </>
  )
}

function Spray({ live }: { live: CutState }) {
  // light leaving the flame in every direction
  const mat = useMemo(() => glowMat('#ffd08a', 1.8, 0.0), [])
  const g = useRef<THREE.Group>(null)
  const dirs = useMemo(() => Array.from({ length: 26 }, (_, i) => (i / 26) * Math.PI * 2), [])
  useFrame(({ clock }) => {
    const k = live.spray ?? 0
    mat.opacity = k * 0.8
    if (g.current) {
      g.current.visible = k > 0.01
      const s = 1 + ((clock.elapsedTime * 0.8) % 1) * 0.25
      g.current.scale.setScalar(s)
    }
  })
  return (
    <group ref={g} position={[-geoOf(live).U, AXIS + geoOf(live).H * 0.55, Z + 0.3]}>
      {dirs.map((a) => (
        <mesh key={a} material={mat} position={[Math.cos(a) * 4.2, Math.sin(a) * 4.2, 0]} rotation-z={a - Math.PI / 2}>
          <cylinderGeometry args={[0.035, 0.035, 5, 6, 1, true]} />
        </mesh>
      ))}
    </group>
  )
}

function Focus({ live }: { live: CutState }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => glowMat('#9fe2ff', 3, 0), [])
  useFrame(({ clock }) => {
    mat.opacity = live.focus ?? 0
    if (ref.current) ref.current.scale.setScalar(0.22 * (1 + Math.sin(clock.elapsedTime * 4) * 0.15))
  })
  return (
    <mesh ref={ref} position={[geoOf(live).F, AXIS, Z + 0.05]} material={mat}>
      <sphereGeometry args={[1, 16, 12]} />
    </mesh>
  )
}

function Light({ live }: { live: CutState }) {
  const warm = useMemo(() => glowMat('#ffb347', 2.6, 0.95), [])
  const g = geoOf(live)
  // rays from the flame's tip through the lens (only where the lens is), meeting at the image's tip
  const rays = useMemo(
    () => [3.1, 2, 0.9, -0.2, -1.3, -2.4, -3.3].map((d, i) => rayThrough(AXIS + d, i * 0.04, g)),
    [g.U, g.V, g.H, g.IMG], // eslint-disable-line react-hooks/exhaustive-deps
  )
  // the parallel ray (through the far focus) used in the focal-length shot
  const parallel = useMemo<Ray>(() => {
    const h = AXIS + g.H
    const s2 = (AXIS - h) / g.F
    const t = thick(Math.min(g.H, LENS_R))
    return {
      pts: [new THREE.Vector3(-40, h, Z + 0.03), new THREE.Vector3(-t / 2, h, Z + 0.03), new THREE.Vector3(t / 2, h + (s2 * t) / 2, Z + 0.03), new THREE.Vector3(g.F, AXIS, Z + 0.03)],
      delay: 0,
    }
  }, [g.F, g.H])
  const blue = useMemo(() => glowMat('#9fe2ff', 2.6, 0.95), [])
  const pl = useMemo(() => ({ rays: 0 }) as CutState, [])
  useFrame(() => {
    pl.rays = (live.focus ?? 0) * 1.0
  })
  return (
    <group>
      <Spray live={live} />
      {rays.map((r, i) => (
        <Beam key={`${i}-${g.U}-${g.V}-${g.H}`} ray={r} live={live} mat={warm} />
      ))}
      <Beam key={`p-${g.F}-${g.H}`} ray={parallel} live={pl} mat={blue} r={0.045} />
      <Focus live={live} />
    </group>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  lens: { at: [0, AXIS + LENS_R + 1.4, Z + 0.5], text: 'Thicker in the middle' },
  image: { at: [V, AXIS - 4.2, Z + 0.5], text: 'Upside down' },
  focus: { at: [F, AXIS - 1.4, Z + 0.5], text: 'Focus' },
  flame: { at: [-U, AXIS + FLAME_H + 1.6, Z + 0.5], text: 'Tip of the flame' },
}

function Scene({ live }: { live: CutState }) {
  return (
    <Studio extent={40} sun={[-30, 48, 36]}>
      <Bench />
      <Candle live={live} />
      <Lens live={live} />
      <Screen live={live} />
      <Light live={live} />
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]

export const opticsShort: ShortDef = {
  id: 'lens',
  title: 'Why a lens turns the world upside down',
  lab: 'engine:optics',
  tryLabel: 'Move the lens yourself',
  initial: { spray: 0, rays: 0, cutLens: 0, image: 0, focus: 0, dim: 1 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [-20, 32, 112], look: [-20, 10, 0], fov: 30 }, // framed for the controls panel on the left
    // the engine's own distances and image (metres → cm, the same scale as the explainer: f = 10 cm, u = 30 cm), shrunk only
    // when a setup would run off the bench; the scene draws them, it computes nothing
    map: (p, r) => {
      const u = Number(r.object_distance ?? p.object_distance ?? 0.3)
      const f = Number(r.focal_length ?? p.focal_length ?? 0.1)
      const v = Number(r.image_distance ?? 0)
      const h = Number(r.object_height ?? p.object_height ?? 0.03)
      const hi = Number(r.image_height ?? 0)
      const s = 100 * Math.min(1, 0.34 / u, 0.24 / Math.max(v, 1e-6), 0.045 / h)
      return { U: u * s, F: f * s, V: v * s, H: h * s, IMG: hi * s, rays: 1, image: 1, spray: 0, cutLens: 0, focus: 0 }
    },
    // a converging lens making a real image (upside down, behind the lens); anything else uses the engine's own figure
    supports: (p) => (p.element ?? 'converging_lens') === 'converging_lens' && Number(p.object_distance ?? 0.3) > Number(p.focal_length ?? 0.1) * 1.05,
  },
  toby: { h: 22, at: [30, 0, 8], lookAt: [0, 12, 0] },
  shots: [
    { say: 'Why does a lens turn the world upside down?', cam: [C(2, 24, 62), C(-1, 21, 54)], look: C(-7, 10, Z), fov: 30, focus: 50, toby: true },
    { say: 'Light leaves the flame in every direction.', cam: [C(-24, 17, 22), C(-26, 16, 18)], look: C(-U, AXIS + 1.5, Z), fov: 28, focus: 6, cue: { at: 0.15, set: { spray: 1 } } },
    { say: 'Follow the light from its very tip.', cam: [C(-14, 22, 46), C(-12, 20, 40)], look: C(-12, AXIS + 1, Z), fov: 30, focus: 30, set: { spray: 0 }, cue: { at: 0.2, set: { rays: 1 } }, tags: ['flame'] },
    { say: 'Now cut the lens open. It is thicker in the middle.', cam: [C(4, 15, 24), C(2.5, 14, 19)], look: C(0, AXIS, Z), fov: 28, focus: 8, cue: { at: 0.3, set: { cutLens: 1 } }, tags: ['lens'] },
    { say: 'Light slows down in glass, so every ray bends towards the thicker part.', cam: [C(1.6, AXIS + 3.2, 9), C(1.1, AXIS + 2.8, 7)], look: C(0, AXIS + 2, Z), fov: 26, focus: 2.5 },
    { say: 'It bends going in, and again coming out.', cam: [C(-1.4, AXIS + 3.4, 6.2), C(-1, AXIS + 3.2, 5)], look: C(0, AXIS + 2.9, Z), fov: 24, focus: 1.6 },
    { say: 'And every ray from the tip of the flame meets again, right here.', cam: [C(21, 14, 22), C(19, 13, 18)], look: C(V, AXIS - 1, Z), fov: 28, focus: 6, cue: { at: 0.45, set: { image: 1 } } },
    { say: 'The top lands at the bottom.', cam: [C(V - 6, AXIS + 1, 12), C(V - 5, AXIS, 10)], look: C(V, AXIS - 0.6, Z), fov: 26, focus: 4, tags: ['image'] },
    { say: 'So the picture comes out upside down.', cam: [C(-6, 24, 62), C(-6, 22, 55)], look: C(-6, AXIS, Z), fov: 30, focus: 50, tags: ['image'] },
    { say: 'Light coming in straight meets at one point behind the lens.', cam: [C(6, 18, 34), C(5, 16, 29)], look: C(4, AXIS, Z), fov: 28, focus: 12, set: { rays: 0, image: 0 }, cue: { at: 0.15, set: { focus: 1 } }, tags: ['focus'] },
    { say: 'That distance is the focal length.', cam: [C(F + 3, AXIS + 2, 10), C(F + 2, AXIS + 1.5, 8)], look: C(F, AXIS, Z), fov: 26, focus: 3, tags: ['focus'] },
    { say: 'Your eye has a lens too. The picture at the back of your eye is upside down, and your brain flips it.', cam: [C(-34, 20, 30), C(-30, 18, 26)], look: C(-6, AXIS, Z), fov: 30, focus: 30, set: { focus: 0 }, cue: { at: 0.1, set: { rays: 1, image: 1 } } },
    { say: 'Now move the lens yourself in the lab.', cam: [C(-1, 21, 54), C(4, 24, 62)], look: C(-7, 10, Z), fov: 30, focus: 50, toby: true },
  ],
}
