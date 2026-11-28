// Directed films: any question made into a 3D film from a storyboard the backend checked (director.py). Up to four props
// stand on the desk (a free 3D model when one was found, otherwise a shape from the kit), and each shot plays one visual
// from the kit: show, cut open, flow, wave, beam, zoom in, pulse or spin. The lines are the storyboard's; this file
// only builds the props and effects and chooses the camera for each shot.

import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Component, Suspense, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import type { DirectedFilm } from '../api'
import type { CutState } from './cutaway'
import { glowMat, Studio } from './studio'
import type { ShortDef, Shot, V3 } from './types'
import { card } from './worldsShort'

type Prop = DirectedFilm['props'][number]
type Visual = DirectedFilm['shots'][number]['visual']

const SIZE = { small: 9, medium: 15, large: 22 } as const
const XS: Record<number, number[]> = { 1: [0], 2: [-17, 17], 3: [-26, 0, 26], 4: [-36, -12, 12, 36] }
const GLOW = '#8fd8ff'

interface Placed {
  p: Prop
  x: number
  s: number // the prop's largest dimension, cm
}
function place(props: Prop[]): Placed[] {
  const xs = XS[Math.min(4, Math.max(1, props.length))]
  return props.slice(0, 4).map((p, i) => ({ p, x: xs[i], s: SIZE[p.size] ?? 15 }))
}
const top = (q: Placed): V3 => [q.x, q.s * 0.85, 0]
const mid = (q: Placed): V3 => [q.x, q.s * 0.5, 0]

// ---------- props ----------

function KitShape({ p, s }: { p: Prop; s: number }) {
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: p.color, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 }), [p.color])
  const dark = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#15171c', roughness: 0.2, clearcoat: 1 }), [])
  const coil = useMemo(() => {
    const pts = Array.from({ length: 200 }, (_, i) => new THREE.Vector3(Math.cos(i * 0.38) * s * 0.25, (i / 200) * s * 0.8, Math.sin(i * 0.38) * s * 0.25))
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 300, s * 0.025, 8)
  }, [s])
  switch (p.look) {
    case 'screen':
      return (
        <group>
          <mesh position={[0, s * 0.36, 0]} material={mat} castShadow>
            <boxGeometry args={[s, s * 0.6, s * 0.07]} />
          </mesh>
          <mesh position={[0, s * 0.36, s * 0.04]} material={dark}>
            <boxGeometry args={[s * 0.92, s * 0.52, 0.02]} />
          </mesh>
          <mesh position={[0, s * 0.03, 0]} material={mat} castShadow>
            <boxGeometry args={[s * 0.35, s * 0.06, s * 0.2]} />
          </mesh>
        </group>
      )
    case 'sphere':
    case 'sun':
      return (
        <mesh position={[0, s / 2, 0]} castShadow material={p.look === 'sun' ? glowMat('#ffcf6b', 2.2) : mat}>
          <sphereGeometry args={[s / 2, 40, 28]} />
        </mesh>
      )
    case 'cylinder':
      return (
        <mesh position={[0, s / 2, 0]} material={mat} castShadow>
          <cylinderGeometry args={[s * 0.3, s * 0.3, s, 32]} />
        </mesh>
      )
    case 'disc':
      return (
        <mesh position={[0, s * 0.08, 0]} material={mat} castShadow>
          <cylinderGeometry args={[s / 2, s / 2, s * 0.12, 40]} />
        </mesh>
      )
    case 'ring':
      return (
        <mesh position={[0, s / 2, 0]} material={mat} castShadow>
          <torusGeometry args={[s * 0.38, s * 0.09, 16, 48]} />
        </mesh>
      )
    case 'coil':
      return <mesh geometry={coil} material={mat} castShadow />
    case 'tube':
      return (
        <mesh position={[0, s * 0.15, 0]} rotation-z={Math.PI / 2} material={mat} castShadow>
          <cylinderGeometry args={[s * 0.13, s * 0.13, s, 24]} />
        </mesh>
      )
    case 'cone':
      return (
        <mesh position={[0, s / 2, 0]} material={mat} castShadow>
          <coneGeometry args={[s * 0.4, s, 32]} />
        </mesh>
      )
    case 'panel':
      return (
        <mesh position={[0, s * 0.3, 0]} rotation-x={-0.6} material={mat} castShadow>
          <boxGeometry args={[s, s * 0.04, s * 0.65]} />
        </mesh>
      )
    case 'person':
      return (
        <group>
          <mesh position={[0, s * 0.35, 0]} material={mat} castShadow>
            <capsuleGeometry args={[s * 0.14, s * 0.42, 8, 16]} />
          </mesh>
          <mesh position={[0, s * 0.8, 0]} material={mat} castShadow>
            <sphereGeometry args={[s * 0.13, 24, 16]} />
          </mesh>
        </group>
      )
    case 'cloud':
      return (
        <group position={[0, s * 0.45, 0]}>
          {[
            [0, 0, 0, 0.3],
            [-0.25, -0.05, 0, 0.22],
            [0.25, -0.05, 0, 0.24],
            [0.1, 0.12, 0, 0.2],
          ].map(([x, y, z, r], i) => (
            <mesh key={i} position={[x * s, y * s, z * s]} castShadow>
              <sphereGeometry args={[r * s, 24, 16]} />
              <meshPhysicalMaterial color="#f4f6fa" roughness={0.9} />
            </mesh>
          ))}
        </group>
      )
    case 'drop':
      return (
        <mesh position={[0, s * 0.4, 0]} scale={[1, 1.3, 1]} castShadow>
          <sphereGeometry args={[s * 0.3, 32, 24]} />
          <meshPhysicalMaterial color={p.color} transmission={0.6} roughness={0.1} thickness={2} />
        </mesh>
      )
    default:
      return (
        <mesh position={[0, s * 0.37, 0]} material={mat} castShadow>
          <boxGeometry args={[s, s * 0.74, s * 0.6]} />
        </mesh>
      )
  }
}

/** A downloaded model, scaled so its largest side is `s` and standing on the desk. */
function Model({ url, s }: { url: string; s: number }) {
  const { scene } = useGLTF(url)
  const obj = useMemo(() => {
    const o = scene.clone(true)
    const box = new THREE.Box3().setFromObject(o)
    const size = box.getSize(new THREE.Vector3())
    const k = s / Math.max(size.x, size.y, size.z, 1e-6)
    o.scale.setScalar(k)
    const b2 = new THREE.Box3().setFromObject(o)
    const c = b2.getCenter(new THREE.Vector3())
    o.position.set(-c.x, -b2.min.y, -c.z)
    o.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) {
        m.castShadow = true
        m.receiveShadow = true
      }
    })
    return o
  }, [scene, s])
  return <primitive object={obj} />
}

/** If a model fails to load, the kit's shape stands in. */
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function PropView({ q, live, spinKey }: { q: Placed; live: CutState; spinKey: string }) {
  const g = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (g.current && (live[spinKey] ?? 0) > 0.05) g.current.rotation.y += dt * 1.2 * (live[spinKey] ?? 0)
  })
  const name = useMemo(() => new THREE.MeshBasicMaterial({ map: card([[q.p.name.replace(/^./, (c) => c.toUpperCase()), 28, 500, '#1b1712']], 200, 52, 'rgba(255,255,255,0.92)'), transparent: true, toneMapped: false, depthWrite: true }), [q.p.name])
  const shape = <KitShape p={q.p} s={q.s} />
  return (
    <group position={[q.x, 0, 0]}>
      <group ref={g}>
        {q.p.model_url ? (
          <Fallback fallback={shape}>
            <Suspense fallback={shape}>
              <Model url={q.p.model_url} s={q.s} />
            </Suspense>
          </Fallback>
        ) : (
          shape
        )}
      </group>
      <mesh material={name} position={[0, 0.9, q.s * 0.45 + 3]} rotation-x={-0.5}>
        <planeGeometry args={[6.2, 1.6]} />
      </mesh>
    </group>
  )
}

// ---------- the kit's effects: one per shot, faded in and out by the scene value v<k> ----------

function useFade(live: CutState, key: string, mats: (THREE.Material & { opacity: number })[], base = 1) {
  useFrame(() => {
    const k = Math.min(1, live[key] ?? 0)
    for (const m of mats) m.opacity = k * base
  })
}

function Label({ text, at, live, k }: { text: string; at: V3; live: CutState; k: string }) {
  // depthWrite on: the depth-of-field pass reads depth, and a label that writes none is blurred like the wall behind it
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: card([[text, 30, 500, '#ffffff']], 260, 56, 'rgba(20,24,32,0.82)'), transparent: true, toneMapped: false, depthWrite: true, opacity: 0 }), [text])
  useFade(live, k, [mat])
  return (
    <mesh material={mat} position={at}>
      <planeGeometry args={[7.6, 1.64]} />
    </mesh>
  )
}

function arc(a: V3, b: V3, lift: number) {
  const m = new THREE.Vector3((a[0] + b[0]) / 2, Math.max(a[1], b[1]) + lift, (a[2] + b[2]) / 2 + 2)
  return new THREE.QuadraticBezierCurve3(new THREE.Vector3(...a), m, new THREE.Vector3(...b))
}

function Flow({ a, b, color, live, k }: { a: V3; b: V3; color: string; live: CutState; k: string }) {
  const N = 46
  const ref = useRef<THREE.InstancedMesh>(null)
  const mat = useMemo(() => glowMat(color, 2.4, 0), [color])
  const curve = useMemo(() => arc(a, b, 8), [a, b])
  const tmp = useMemo(() => new THREE.Object3D(), [])
  useFade(live, k, [mat])
  useFrame(({ clock }) => {
    const m = ref.current
    if (!m) return
    m.visible = mat.opacity > 0.01
    const t = clock.elapsedTime
    for (let i = 0; i < N; i++) {
      const u = (i / N + t * 0.22) % 1
      const p = curve.getPoint(u)
      tmp.position.set(p.x + Math.sin(i * 7.1 + t * 3) * 0.3, p.y + Math.cos(i * 3.3 + t * 2) * 0.3, p.z)
      tmp.scale.setScalar(0.32 + 0.12 * Math.sin(i + t * 4))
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

function Wave({ a, b, color, live, k }: { a: V3; b: V3; color: string; live: CutState; k: string }) {
  const N = 90
  const ref = useRef<THREE.InstancedMesh>(null)
  const mat = useMemo(() => glowMat(color, 2.2, 0), [color])
  const tmp = useMemo(() => new THREE.Object3D(), [])
  useFade(live, k, [mat])
  useFrame(({ clock }) => {
    const m = ref.current
    if (!m) return
    m.visible = mat.opacity > 0.01
    const t = clock.elapsedTime
    const A = new THREE.Vector3(...a)
    const B = new THREE.Vector3(...b)
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1)
      const p = A.clone().lerp(B, u)
      p.y += 4 + Math.sin(u * Math.PI * 6 - t * 5) * 2.2 * Math.sin(u * Math.PI)
      tmp.position.copy(p)
      tmp.scale.setScalar(0.28)
      tmp.updateMatrix()
      m.setMatrixAt(i, tmp.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} material={mat} frustumCulled={false}>
      <sphereGeometry args={[1, 8, 6]} />
    </instancedMesh>
  )
}

function Beam({ a, b, color, live, k }: { a: V3; b: V3; color: string; live: CutState; k: string }) {
  const mat = useMemo(() => glowMat(color, 2.6, 0), [color])
  const { pos, len, quat } = useMemo(() => {
    const A = new THREE.Vector3(...a)
    const B = new THREE.Vector3(...b)
    const d = B.clone().sub(A)
    return { pos: A.clone().add(B).multiplyScalar(0.5), len: d.length(), quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()) }
  }, [a, b])
  useFade(live, k, [mat], 0.55)
  return (
    <mesh position={pos} quaternion={quat} material={mat}>
      <cylinderGeometry args={[0.5, 1.4, len, 24, 1, true]} />
    </mesh>
  )
}

function Pulse({ at, r, color, live, k }: { at: V3; r: number; color: string; live: CutState; k: string }) {
  const mat = useMemo(() => glowMat(color, 1.8, 0), [color])
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    const v = Math.min(1, live[k] ?? 0)
    const u = (clock.elapsedTime * 0.8) % 1
    mat.opacity = v * (1 - u) * 0.7
    if (ref.current) {
      ref.current.visible = v > 0.01
      ref.current.scale.setScalar(r * (0.7 + u * 0.8))
    }
  })
  return (
    <mesh ref={ref} position={at} material={mat}>
      <sphereGeometry args={[1, 32, 20]} />
    </mesh>
  )
}

/** The target's insides: its parts slide out side by side in front of it, each in its own colour, each named. */
const PART_COLOURS = ['#9fc4ff', '#ffb36b', '#8be0a4', '#e59ad6', '#f2d36b']
export const cutawayAt = (q: { x: number; s: number }): V3 => [q.x, q.s * 0.45, q.s * 0.55 + 7]
const partW = (q: { s: number }) => Math.max(4.2, q.s * 0.34)

function Cutaway({ q, parts, live, k }: { q: Placed; parts: string[]; color: string; live: CutState; k: string }) {
  const g = useRef<THREE.Group>(null)
  const mats = useMemo(() => parts.map((_, i) => new THREE.MeshPhysicalMaterial({ color: PART_COLOURS[i % PART_COLOURS.length], transparent: true, opacity: 0, roughness: 0.35, clearcoat: 0.7 })), [parts])
  useFade(live, k, mats, 0.95)
  const w = partW(q)
  const n = parts.length
  useFrame(() => {
    const v = Math.min(1, live[k] ?? 0)
    if (!g.current) return
    g.current.visible = v > 0.01
    g.current.children.forEach((c) => {
      const i = c.userData.i as number
      c.position.x = (i - (n - 1) / 2) * (w + 1.6) * v
    })
  })
  return (
    <group ref={g} position={cutawayAt(q)}>
      {parts.map((name, i) => (
        <group key={name + i} userData={{ i }}>
          <mesh material={mats[i]}>
            <boxGeometry args={[w, w * 0.75, 0.6]} />
          </mesh>
          <Label text={name} at={[0, w * 0.375 + 1.4, 0.4]} live={live} k={k} />
        </group>
      ))}
    </group>
  )
}

/** A dive into the target's surface: a grid of tiny glowing units. */
function Zoom({ q, color, live, k }: { q: Placed; color: string; live: CutState; k: string }) {
  const N = 12 * 8
  const ref = useRef<THREE.InstancedMesh>(null)
  const cols = useMemo(() => [new THREE.Color(color).multiplyScalar(2), new THREE.Color('#ff6b6b').multiplyScalar(1.6), new THREE.Color('#7dff9c').multiplyScalar(1.6)], [color])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0 }), [])
  const tmp = useMemo(() => new THREE.Object3D(), [])
  useFade(live, k, [mat])
  useFrame(({ clock }) => {
    const m = ref.current
    if (!m) return
    m.visible = mat.opacity > 0.01
    const t = clock.elapsedTime
    for (let i = 0; i < N; i++) {
      const x = (i % 12) - 5.5
      const y = Math.floor(i / 12) - 3.5
      tmp.position.set(x * 0.55, y * 0.55, 0)
      tmp.scale.setScalar(0.2 + 0.05 * Math.sin(t * 3 + i * 1.7))
      tmp.updateMatrix()
      m.setMatrixAt(i, tmp.matrix)
      m.setColorAt(i, cols[i % 3].clone().multiplyScalar(0.6 + 0.4 * Math.sin(t * 2 + i)))
    }
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} material={mat} position={[q.x, q.s * 0.5, q.s * 0.35 + 3]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 0.3]} />
    </instancedMesh>
  )
}

function Effect({ v, k, placed, live }: { v: Visual; k: string; placed: Record<string, Placed>; live: CutState }) {
  const t = placed[v.target]
  if (!t) return null
  const o = v.to ? placed[v.to] : undefined
  const color = v.color ?? GLOW
  const label = v.label ? <Label text={v.label} at={o ? [(t.x + o.x) / 2, Math.max(t.s, o.s) + 7, 2] : [t.x, t.s + 5, 1]} live={live} k={k} /> : null
  let fx: ReactNode = null
  if (v.kind === 'flow' && o) fx = <Flow a={top(t)} b={top(o)} color={color} live={live} k={k} />
  else if (v.kind === 'wave' && o) fx = <Wave a={top(t)} b={top(o)} color={color} live={live} k={k} />
  else if (v.kind === 'beam' && o) fx = <Beam a={mid(t)} b={mid(o)} color={color} live={live} k={k} />
  else if (v.kind === 'pulse') fx = <Pulse at={mid(t)} r={t.s * 0.75} color={color} live={live} k={k} />
  else if (v.kind === 'cutaway') fx = <Cutaway q={t} parts={v.parts} color={color} live={live} k={k} />
  else if (v.kind === 'zoom') fx = <Zoom q={t} color={color} live={live} k={k} />
  return (
    <>
      {fx}
      {label}
      {v.kind === 'zoom' && v.parts[0] && <Label text={v.parts[0]} at={[t.x, t.s * 0.5 + 3.4, t.s * 0.35 + 3]} live={live} k={k} />}
    </>
  )
}

function makeScene(f: DirectedFilm) {
  const placed = place(f.props)
  const byId = Object.fromEntries(placed.map((q) => [q.p.id, q]))
  const spinOf = (id: string) => `spin_${id}`
  return function DirectedScene({ live }: { live: CutState; tags: string[] }) {
    return (
      <Studio extent={60} sun={[-36, 64, 46]}>
        {placed.map((q) => (
          <PropView key={q.p.id} q={q} live={live} spinKey={spinOf(q.p.id)} />
        ))}
        {f.shots.map((s, i) => (
          <Effect key={i} v={s.visual} k={`v${i}`} placed={byId} live={live} />
        ))}
      </Studio>
    )
  }
}

// ---------- the film ----------

const C = (x: number, y: number, z: number): V3 => [x, y, z]

export function makeDirectedFilm(f: DirectedFilm): ShortDef {
  const placed = place(f.props)
  const byId = Object.fromEntries(placed.map((q) => [q.p.id, q]))
  const span = placed.length > 1 ? placed[placed.length - 1].x - placed[0].x : 0
  const hi = Math.max(...placed.map((q) => q.s))
  const wide = { cam: [C(8, hi * 1.1 + 12, span * 0.8 + 50), C(5, hi + 10, span * 0.75 + 45)] as [V3, V3], look: C(2, hi * 0.42, 0), fov: 32, focus: 60 }
  const n = f.shots.length
  const shots: Shot[] = f.shots.map((s, i) => {
    const v = s.visual
    const t = byId[v.target] ?? placed[0]
    const o = v.to ? byId[v.to] : undefined
    const set: CutState = Object.fromEntries(f.shots.map((_, j) => [`v${j}`, j === i ? 1 : 0]))
    for (const q of placed) set[`spin_${q.p.id}`] = v.kind === 'spin' && q === t ? 1 : 0
    const toby = i === 0 || i === n - 1
    let cam: [V3, V3]
    let look: V3
    let focus: number
    if (toby) {
      ;({ cam, look, focus } = wide)
    } else if ((v.kind === 'flow' || v.kind === 'wave' || v.kind === 'beam') && o) {
      const mx = (t.x + o.x) / 2
      const d = Math.abs(t.x - o.x) * 1.15 + 34
      cam = [C(mx + 6, hi + 12, d + 4), C(mx + 3, hi + 10, d)]
      look = C(mx, hi * 0.6, 0)
      focus = d * 0.8
    } else if (v.kind === 'cutaway') {
      // straight on to the row of parts, far enough back to see them all
      const [cx, cy, cz] = cutawayAt(t)
      const row = v.parts.length * (Math.max(4.2, t.s * 0.34) + 1.6)
      const d = row * 1.25 + 10
      cam = [C(cx + 3, cy + 4, cz + d + 3), C(cx + 1.5, cy + 3, cz + d)]
      look = C(cx, cy - 1.2, cz)
      focus = d * 0.9
    } else if (v.kind === 'zoom') {
      const z = t.s * 0.35 + 3
      cam = [C(t.x + 2, t.s * 0.5 + 1, z + 16), C(t.x + 1, t.s * 0.5 + 0.5, z + 9)]
      look = C(t.x, t.s * 0.5, z)
      focus = 8
    } else {
      cam = [C(t.x + t.s * 0.8, t.s * 0.9 + 6, t.s * 2.4 + 18), C(t.x + t.s * 0.55, t.s * 0.8 + 5, t.s * 2.1 + 15)]
      look = C(t.x, t.s * 0.45, 0)
      focus = t.s * 2 + 14
    }
    return { say: s.say, toby, cam, look, fov: 30, focus, set }
  })
  const initial: CutState = Object.fromEntries(f.shots.map((_, j) => [`v${j}`, 0]))
  return {
    id: 'directed',
    title: f.title,
    lab: f.lab ?? '',
    tryLabel: 'Open the closest lab',
    initial,
    Scene: makeScene(f),
    shots,
    toby: { at: C(-50, 0, 10), lookAt: C(0, 10, 0) },
  }
}
