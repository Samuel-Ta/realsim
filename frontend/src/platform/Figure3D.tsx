// Draws an engine's Figure as a 3D lab: the same primitives, numbers and animation frames as the 2D
// diagram, given depth, materials and light. It computes no physics. Every position comes from the
// figure or its frames; the scene's scale, marker sizes, materials and set pieces (bench, gantry,
// clamps, board, glass cell, stars) are presentation only, and no number is drawn that the engine
// didn't send.

import { ContactShadows, Line, MeshTransmissionMaterial, OrbitControls, PerformanceMonitor, Trail } from '@react-three/drei'
import { capDpr } from '../shorts/renderScale'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import * as THREE from 'three'
import type { Line2, LineSegments2 } from 'three-stdlib'
import { DeskRoom, ROOM_BACKGROUND, StudioReflections } from '../shorts/studio'
import { createLabelRegistry, LabelContext, LabelLayer, LabelProjector, useLabel } from '../three/labels'
import { PhysicalMaterial } from '../three/materials'
import { Model, preloadModels } from '../three/models'
import { antialias, occlusion } from '../three/postfx'
import { POST, QUALITY, type EnvironmentId, type QualitySettings, type QualityTier } from '../three/visualConfig'
import { animDuration, colourCode, frameAt, FrameStore, ROLE_COLOR } from './figureAnim'
import type { CirclePrim, ComponentPrim, Figure, LinePrim, P2, PolygonPrim, TextPrim } from './figure'

// --- layout: how each engine's figure is placed in the lab (presentation only) -------------------

type Plane = 'upright' | 'floor'
interface Layout {
  plane: Plane // upright: the figure stands in the x–y plane; floor: it lies flat (x → x, y → −z)
  width: number // world size the figure is fitted into
  height: number
  lift: number // height of the figure's bottom (upright) or of its plane (floor) above the platform
  env: EnvironmentId
  view: [number, number, number] // camera offset from the centre, in units of the scene size
  depth: Record<string, number> // primitive id -> offset out of the figure plane (separates overlapping curves)
}

const BASE: Layout = { plane: 'upright', width: 4.4, height: 2.2, lift: 0.5, env: 'observatory', view: [0.32, 0.26, 1.5], depth: {} }
const LAYOUTS: Record<string, Partial<Layout>> = {
  optics: { width: 5, height: 1.5, lift: 0.8, env: 'observatory', view: [0.28, 0.22, 1.25] },
  circuits: { plane: 'floor', width: 4.6, height: 2.6, lift: 0.1, env: 'studio', view: [0.04, 0.82, 0.92] },
  fields: { width: 4, height: 3, lift: 0.35, env: 'energy', view: [0.36, 0.22, 1.45] },
  pendulum: { width: 3.4, height: 2.4, lift: 0.25, env: 'observatory', view: [0.4, 0.14, 1.35] },
  waves: { width: 5, height: 1.2, lift: 0.85, env: 'observatory', view: [0.34, 0.3, 1.2], depth: { right: 0.5, left: -0.5 } },
  orbits: { plane: 'floor', width: 4.2, height: 4.2, lift: 1.1, env: 'observatory', view: [0.06, 0.5, 1.3] },
  gas: { width: 2.6, height: 2.6, lift: 0.3, env: 'energy', view: [0.55, 0.3, 2.1] },
  projectile: { width: 5.4, height: 2.2, lift: 0.0, env: 'observatory', view: [0.12, 0.3, 1.2] },
  atwood: { width: 2.4, height: 3.2, lift: 0.1, env: 'observatory', view: [0.32, 0.1, 1.45] },
  ballistic: { width: 3.2, height: 2.2, lift: 0.55, env: 'observatory', view: [0.3, 0.12, 1.35] },
}
const layoutFor = (engine: string): Layout => ({ ...BASE, ...LAYOUTS[engine] })

export interface Fit {
  sx: number
  sy: number
  x0: number
  x1: number
  y0: number
  y1: number
}

function fitFor(fig: Figure, L: Layout): Fit {
  const [[x0, y0], [x1, y1]] = fig.axes.bounds
  const dx = x1 - x0 || 1
  const dy = y1 - y0 || 1
  let sx = L.width / dx
  let sy = L.height / dy
  if (fig.axes.equal) sx = sy = Math.min(sx, sy)
  return { sx, sy, x0, x1, y0, y1 }
}

/** Keep the scale while the new figure still sits well in the old frame, so a longer pendulum looks longer. */
function stillFits(f: Fit, fig: Figure): boolean {
  const [[x0, y0], [x1, y1]] = fig.axes.bounds
  const dx = f.x1 - f.x0
  const dy = f.y1 - f.y0
  const inside = x0 >= f.x0 - 0.12 * dx && x1 <= f.x1 + 0.12 * dx && y0 >= f.y0 - 0.12 * dy && y1 <= f.y1 + 0.12 * dy
  const notTiny = x1 - x0 >= 0.45 * dx || y1 - y0 >= 0.45 * dy
  return inside && notTiny
}

interface Mapper {
  set: (out: THREE.Vector3, p: P2, z?: number) => THREE.Vector3
  v: (p: P2, z?: number) => THREE.Vector3
  s: number // world units per figure unit (the smaller of the two scales)
  px: number // world units per pixel of the 2D diagram (for marker sizes given in pixels)
}

function makeMapper(f: Fit, L: Layout): Mapper {
  const cx = (f.x0 + f.x1) / 2
  const cy = (f.y0 + f.y1) / 2
  const set = (o: THREE.Vector3, [x, y]: P2, z = 0) =>
    L.plane === 'upright' ? o.set((x - cx) * f.sx, L.lift + (y - f.y0) * f.sy, z) : o.set((x - cx) * f.sx, L.lift + z, -(y - cy) * f.sy)
  return { set, v: (p, z) => set(new THREE.Vector3(), p, z), s: Math.min(f.sx, f.sy), px: ((f.x1 - f.x0) * f.sx) / 848 }
}

interface Ctx {
  engine: string
  layout: Layout
  m: Mapper
  size: number
  q: QualitySettings
  envId: EnvironmentId
  frame: FrameStore
  animated: Set<string>
  texts: Set<string> // the figure's own text labels
}

// --- small building blocks ---------------------------------------------------------------------

/** The projectile figure colours each launch, as the textbook does. */
const LAUNCH = ['#ff8a3d', '#2ec4b6', '#a06bff']
const launchColour = (id: string) => {
  const m = id.match(/(\d+)$/)
  return m ? LAUNCH[Number(m[1]) % LAUNCH.length] : null
}

const Y = new THREE.Vector3(0, 1, 0)
const glow = (c: string, k: number) => new THREE.Color(c).multiplyScalar(k)
const towards = (dir: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(Y, dir.clone().normalize())

/** A glowing (or metal) tube through points. */
function Tube({ pts, radius, color, k = 2.4, opacity = 1, metal, insulated }: { pts: THREE.Vector3[]; radius: number; color: string; k?: number; opacity?: number; metal?: boolean; insulated?: boolean }) {
  const geo = useMemo(() => {
    const path = new THREE.CurvePath<THREE.Vector3>()
    for (let i = 1; i < pts.length; i++) if (pts[i].distanceToSquared(pts[i - 1]) > 1e-14) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]))
    if (!path.curves.length) return null
    return new THREE.TubeGeometry(path, Math.min(480, Math.max(16, pts.length * 6)), radius, 8, false)
  }, [pts, radius])
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  return (
    <mesh geometry={geo} castShadow={metal || insulated}>
      {insulated ? <meshPhysicalMaterial color={color} roughness={0.42} clearcoat={0.5} clearcoatRoughness={0.3} /> : metal ? <meshStandardMaterial color={color} metalness={0.85} roughness={0.32} /> : <meshBasicMaterial color={glow(color, k)} toneMapped={false} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />}
    </mesh>
  )
}

/** A cord drawn as a real 3D tube that follows an animated line every frame (a string, a thread). */
function AnimCord({ p, ctx, z, radius, color }: { p: LinePrim; ctx: Ctx; z: number; radius: number; color: string }) {
  const mesh = useRef<THREE.Mesh>(null)
  const build = (pts: THREE.Vector3[]) => (pts.length < 2 ? null : new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(220, Math.max(8, pts.length * 2)), radius, 7, false))
  const first = useMemo(() => build(p.points.map((q) => ctx.m.v(q, z))), [p, ctx.m, z, radius]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const pts = ctx.frame.now[p.id]
    const m = mesh.current
    if (!pts || !m || pts.length < 2) return
    const g = build(pts.map((q) => ctx.m.v(q, z)))
    if (!g) return
    m.geometry.dispose()
    m.geometry = g
  })
  useEffect(() => () => mesh.current?.geometry.dispose(), [])
  if (!first) return null
  return (
    <mesh ref={mesh} geometry={first} castShadow>
      <meshPhysicalMaterial color={color} roughness={0.8} sheen={1} sheenRoughness={0.5} sheenColor="#ffffff" />
    </mesh>
  )
}

/** A cone whose tip is at `tip`, pointing along `dir`. */
function Head({ tip, dir, len, color, k = 2.4, opacity = 1 }: { tip: THREE.Vector3; dir: THREE.Vector3; len: number; color: string; k?: number; opacity?: number }) {
  const { pos, quat } = useMemo(() => {
    const d = dir.clone().normalize()
    return { pos: tip.clone().addScaledVector(d, -len / 2), quat: towards(d) }
  }, [tip, dir, len])
  return (
    <mesh position={pos} quaternion={quat}>
      <coneGeometry args={[len * 0.36, len, 20]} />
      <meshBasicMaterial color={glow(color, k)} toneMapped={false} transparent={opacity < 1} opacity={opacity} />
    </mesh>
  )
}

/** A solid rod between two points. */
function Rod({ a, b, r, children, cast = true }: { a: THREE.Vector3; b: THREE.Vector3; r: number; children: ReactElement; cast?: boolean }) {
  const { pos, quat, len } = useMemo(() => {
    const d = b.clone().sub(a)
    return { pos: a.clone().add(b).multiplyScalar(0.5), quat: towards(d.lengthSq() > 0 ? d : Y), len: d.length() }
  }, [a, b])
  return (
    <mesh position={pos} quaternion={quat} castShadow={cast} receiveShadow>
      <cylinderGeometry args={[r, r, len, 20]} />
      {children}
    </mesh>
  )
}

/** A 3D arrow (the object and image in optics, forces). */
function Arrow({ a, b, r, color, k = 2, opacity = 1 }: { a: THREE.Vector3; b: THREE.Vector3; r: number; color: string; k?: number; opacity?: number }) {
  const d = useMemo(() => b.clone().sub(a), [a, b])
  const L = d.length()
  const head = Math.min(L * 0.32, r * 7)
  const shaftEnd = useMemo(() => b.clone().addScaledVector(d.clone().normalize(), -head * 0.9), [b, d, head])
  if (L < 1e-9) return null
  return (
    <group>
      <Rod a={a} b={shaftEnd} r={r} cast={false}>
        <meshBasicMaterial color={glow(color, k)} toneMapped={false} transparent={opacity < 1} opacity={opacity} />
      </Rod>
      <Head tip={b} dir={d} len={head} color={color} k={k} opacity={opacity} />
    </group>
  )
}

/** An HTML label pinned to a point in the scene. */
function Label({ id, at, text, color, html, kind = 'note' }: { id: string; at: THREE.Vector3; text: string; color: string; html?: string; kind?: 'note' | 'component' | 'physical' }) {
  const e = useLabel(id, text, color, kind)
  e.html = html
  useFrame(() => {
    e.anchor.copy(at)
    e.visible = true
    e.alpha = 1
  })
  return null
}

/** A line that follows the engine's animation frames (Line2: screen-space width, updated in place). */
function AnimLine({ p, ctx, z, color, k, width, dashed }: { p: LinePrim; ctx: Ctx; z: number; color: string; k: number; width: number; dashed: boolean }) {
  const ref = useRef<Line2 | LineSegments2>(null)
  const init = useMemo(() => p.points.map((q) => ctx.m.v(q, z)), [p, ctx.m, z])
  const tmp = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const pts = ctx.frame.now[p.id]
    const line = ref.current
    if (!pts || !line || pts.length < 2) return
    const arr = new Float32Array(pts.length * 3)
    pts.forEach((q, i) => {
      ctx.m.set(tmp, q, z)
      arr[i * 3] = tmp.x
      arr[i * 3 + 1] = tmp.y
      arr[i * 3 + 2] = tmp.z
    })
    line.geometry.setPositions(arr)
    if (dashed) line.computeLineDistances()
  })
  return <Line ref={ref} points={init} color={glow(color, k)} lineWidth={width} dashed={dashed} dashSize={ctx.size * 0.02} gapSize={ctx.size * 0.014} toneMapped={false} transparent opacity={dashed ? 0.8 : 1} />
}

/** The head of an animated arrow: follows the last segment of the line's current frame. */
function AnimHead({ id, ctx, z, color, len }: { id: string; ctx: Ctx; z: number; color: string; len: number }) {
  const ref = useRef<THREE.Mesh>(null)
  const a = useMemo(() => new THREE.Vector3(), [])
  const b = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const pts = ctx.frame.now[id]
    const m = ref.current
    if (!m || !pts || pts.length < 2) return
    ctx.m.set(a, pts[pts.length - 2], z)
    ctx.m.set(b, pts[pts.length - 1], z)
    const d = b.clone().sub(a)
    m.visible = d.lengthSq() > 1e-10
    if (!m.visible) return
    d.normalize()
    m.quaternion.setFromUnitVectors(Y, d)
    m.position.copy(b).addScaledVector(d, -len / 2)
  })
  return (
    <mesh ref={ref}>
      <coneGeometry args={[len * 0.38, len, 18]} />
      <meshBasicMaterial color={glow(color, 2.4)} toneMapped={false} />
    </mesh>
  )
}

/** A marker flag where a projectile lands (display). */
function Flag({ at, color, size }: { at: THREE.Vector3; color: string; size: number }) {
  const h = size * 0.07
  return (
    <group position={at}>
      <mesh position={[0, h / 2, 0]}>
        <cylinderGeometry args={[size * 0.0018, size * 0.0018, h, 8]} />
        <meshStandardMaterial color="#d4d9df" metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[size * 0.014, h * 0.82, 0]}>
        <planeGeometry args={[size * 0.028, size * 0.018]} />
        <meshBasicMaterial color={glow(color, 1.6)} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  )
}

// --- primitives ---------------------------------------------------------------------------------

function LineThing({ p, ctx }: { p: LinePrim; ctx: Ctx }) {
  const { m, size, layout } = ctx
  const z = layout.depth[p.id] ?? 0
  const pts = useMemo(() => p.points.map((q) => m.v(q, z)), [p, m, z])
  const color = ROLE_COLOR[p.role]
  const dashed = p.style !== 'solid'
  const last = pts[pts.length - 1]
  const end = useMemo(() => (pts.length > 1 ? pts[pts.length - 1].clone().sub(pts[pts.length - 2]) : Y), [pts])
  const mid = useMemo(() => {
    if (pts.length < 2) return null
    const i = Math.max(1, Math.floor(pts.length / 2))
    return { at: pts[i].clone().add(pts[i - 1]).multiplyScalar(0.5).addScaledVector(pts[i].clone().sub(pts[i - 1]).normalize(), size * 0.012), dir: pts[i].clone().sub(pts[i - 1]) }
  }, [pts, size])
  const label = p.label && pts.length ? <Label id={`line-${p.id}-${p.label}`} at={labelAnchor(pts, ctx)} text={p.label} color={color} /> : null

  if (pts.length < 2) return null
  if (p.id && ctx.animated.has(p.id)) {
    const string = p.role === 'wire' && p.points.length > 2
    if (p.role === 'wire' && !dashed)
      // a real cord: a red braided string for the waves, a dark thread for a pendulum
      return (
        <>
          <AnimCord p={p} ctx={ctx} z={z} radius={size * (string ? 0.0042 : 0.0016)} color={string ? '#c8382c' : '#2f3136'} />
          {label}
        </>
      )
    return (
      <>
        <AnimLine p={p} ctx={ctx} z={z} color={string ? ROLE_COLOR.wave : color} k={string ? 2.6 : p.role === 'wire' ? 1.1 : p.role === 'force' ? 2.4 : 1.8} width={string ? 5 : p.role === 'wire' ? 2.2 : p.role === 'force' ? 4 : 2} dashed={dashed} />
        {p.arrow && <AnimHead id={p.id} ctx={ctx} z={z} color={color} len={size * 0.035} />}
        {label}
      </>
    )
  }
  if (p.role === 'surface') return <Surface p={p} pts={pts} ctx={ctx} />
  const lc = ctx.engine === 'projectile' ? launchColour(p.id) : null
  if (lc && p.id.startsWith('traj'))
    return (
      <>
        <Tube pts={pts} radius={size * 0.0035} color={lc} k={2.6} opacity={0.9} />
        <Flag at={pts[pts.length - 1]} color={lc} size={size} />
      </>
    )
  if (lc && p.id.startsWith('v0_')) return <Arrow a={pts[0]} b={pts[1]} r={size * 0.006} color={lc} k={2.4} />
  switch (p.role) {
    case 'ray':
      return (
        <>
          <Tube pts={pts} radius={size * 0.0032} color={color} k={3} />
          {p.arrow && <Head tip={last} dir={end} len={size * 0.03} color={color} k={3} />}
        </>
      )
    case 'field':
      return (
        <>
          <Tube pts={pts} radius={size * 0.0021} color={color} k={2.4} opacity={0.85} />
          {p.arrow && mid && <Head tip={mid.at} dir={mid.dir} len={size * 0.022} color={color} k={2.6} />}
        </>
      )
    case 'object':
    case 'image':
    case 'force':
      if (pts.length === 2)
        return (
          <>
            <Arrow a={pts[0]} b={pts[1]} r={size * 0.006} color={color} k={2.2} opacity={dashed ? 0.45 : 1} />
            {label}
          </>
        )
      break
    case 'trajectory':
      if (!dashed)
        return <Tube pts={pts} radius={size * 0.0022} color={color} k={2.2} opacity={0.7} />
      break
    case 'wire':
      if (!dashed)
        return (
          <>
            <Tube pts={pts} radius={size * 0.0055} color="#c7322b" insulated />
            {label}
          </>
        )
      break
  }
  return (
    <>
      <Line
        points={pts}
        color={glow(color, p.role === 'equipotential' ? 1.8 : p.role === 'guide' || p.role === 'axis' ? 1 : 1.6)}
        lineWidth={Math.max(1, p.width * 1.4)}
        dashed={dashed}
        dashSize={size * (p.style === 'dotted' ? 0.006 : 0.02)}
        gapSize={size * (p.style === 'dotted' ? 0.012 : 0.014)}
        toneMapped={false}
        transparent
        opacity={p.role === 'guide' || p.role === 'axis' ? 0.55 : 0.9}
      />
      {p.arrow && <Head tip={last} dir={end} len={size * 0.022} color={color} k={1.8} />}
      {label}
    </>
  )
}

/** Where a line's label goes: its top end, a little above. */
function labelAnchor(pts: THREE.Vector3[], ctx: Ctx) {
  const top = pts.reduce((a, b) => (ctx.layout.plane === 'upright' ? (b.y > a.y ? b : a) : b.z < a.z ? b : a))
  return top.clone().add(new THREE.Vector3(0, ctx.size * 0.03, 0))
}

function Surface({ p, pts, ctx }: { p: LinePrim; pts: THREE.Vector3[]; ctx: Ctx }) {
  const closed = pts.length >= 4 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-6
  if (p.id === 'element') return <OpticalElement p={p} pts={pts} ctx={ctx} />
  if (closed) return <GlassCell pts={pts} ctx={ctx} />
  if (ctx.engine === 'pendulum') return <Gantry pts={pts} ctx={ctx} />
  if (ctx.engine === 'projectile') return <Field pts={pts} ctx={ctx} />
  if (ctx.engine === 'atwood' || ctx.engine === 'ballistic') return <Ceiling pts={pts} ctx={ctx} />
  return <Tube pts={pts} radius={ctx.size * 0.008} color="#9aa6b5" metal />
}

function CircleThing({ p, ctx }: { p: CirclePrim; ctx: Ctx }) {
  const ref = useRef<THREE.Group>(null)
  const { m, size } = ctx
  const pos = useMemo(() => m.v(p.center, ctx.layout.plane === 'floor' ? 0.02 : 0), [p, m, ctx.layout.plane])
  const animated = !!p.id && ctx.animated.has(p.id)
  useFrame(() => {
    if (!animated || !ref.current) return
    const pts = ctx.frame.now[p.id]
    if (pts?.[0]) m.set(ref.current.position, pts[0], ctx.layout.plane === 'floor' ? 0.02 : 0)
  })
  const sign = p.label === '+' || p.label === '−'
  const r = p.px ? p.r * m.px * 1.15 : p.r * m.s
  let body: ReactElement
  if (sign) {
    const c = p.label === '+' ? '#ff5a5a' : '#5a9bff'
    const R = Math.max(r, size * 0.042)
    // a polished conducting sphere on a clear acrylic stand, as on a school electrostatics bench
    const standH = Math.max(0.05, pos.y - 0.02)
    body = (
      <>
        <mesh castShadow>
          <sphereGeometry args={[R, 48, 32]} />
          <meshPhysicalMaterial color="#e9edf2" metalness={1} roughness={0.1} clearcoat={1} envMapIntensity={1.4} />
        </mesh>
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[R * 1.005, R * 0.09, 12, 64]} />
          <meshStandardMaterial color={c} roughness={0.4} />
        </mesh>
        {ctx.layout.plane !== 'floor' && (
          <group position={[0, -R - standH / 2, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[R * 0.16, R * 0.16, standH, 20]} />
              <meshPhysicalMaterial color="#f4f8fb" roughness={0.05} transmission={ctx.q.materials === 'full' ? 0.95 : 0} transparent opacity={0.6} thickness={R * 0.3} />
            </mesh>
            <mesh position={[0, -standH / 2 + R * 0.08, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[R * 0.8, R * 0.9, R * 0.16, 40]} />
              <meshStandardMaterial color="#2b2e35" roughness={0.5} />
            </mesh>
          </group>
        )}
        <Label id={`charge-${p.center.join(',')}`} at={pos.clone().add(new THREE.Vector3(0, R * 1.9, 0))} text={p.label} color={c} />
      </>
    )
  } else if (p.role === 'body' && ctx.engine === 'orbits') {
    body = <Planet radius={r} />
  } else if (ctx.engine === 'atwood' && p.id === 'pulley') {
    body = <Model name="pulley" scale={r} rotation-y={0} />
  } else if (ctx.engine === 'atwood' && p.id.startsWith('mass')) {
    // the hanger's hook (0.23 model units above the stack) meets the rope's end, 0.16 m above the centre
    body = <Model name="mass_hanger" scale={(0.16 / 0.23) * m.s} />
  } else if (ctx.engine === 'ballistic' && p.id === 'block') {
    body = (
      <mesh castShadow>
        <boxGeometry args={[0.3 * m.s, 0.2 * m.s, 0.18 * m.s]} />
        <meshPhysicalMaterial color="#b07a45" roughness={0.72} clearcoat={0.15} />
      </mesh>
    )
  } else if (ctx.engine === 'ballistic' && p.id === 'bullet') {
    body = (
      <group rotation-z={-Math.PI / 2}>
        <mesh>
          <cylinderGeometry args={[0.012 * m.s, 0.012 * m.s, 0.03 * m.s, 16]} />
          <meshStandardMaterial color="#c9a24a" metalness={1} roughness={0.25} />
        </mesh>
        <mesh position={[0, 0.022 * m.s, 0]}>
          <coneGeometry args={[0.012 * m.s, 0.016 * m.s, 16]} />
          <meshStandardMaterial color="#c9a24a" metalness={1} roughness={0.25} />
        </mesh>
      </group>
    )
  } else if (p.role === 'particle' && ctx.engine === 'projectile') {
    const c = launchColour(p.id) ?? ROLE_COLOR.particle
    body = (
      <mesh castShadow>
        <sphereGeometry args={[size * 0.012, 24, 16]} />
        <meshStandardMaterial color={c} emissive={c} emissiveIntensity={2.2} toneMapped={false} />
      </mesh>
    )
  } else if (p.role === 'body' && ctx.engine === 'pendulum') {
    // a turned brass bob with a hook, as in a school pendulum set
    const R = Math.max(r, size * 0.026)
    body = (
      <group>
        <mesh castShadow>
          <sphereGeometry args={[R, 48, 32]} />
          <meshPhysicalMaterial color="#c9a24a" metalness={1} roughness={0.22} clearcoat={0.6} clearcoatRoughness={0.2} />
        </mesh>
        <mesh position={[0, R * 1.05, 0]} castShadow>
          <cylinderGeometry args={[R * 0.12, R * 0.18, R * 0.3, 16]} />
          <meshPhysicalMaterial color="#c9a24a" metalness={1} roughness={0.25} />
        </mesh>
        <mesh position={[0, R * 1.32, 0]} rotation-y={Math.PI / 2}>
          <torusGeometry args={[R * 0.14, R * 0.035, 8, 24]} />
          <meshStandardMaterial color="#b9c2cc" metalness={1} roughness={0.25} />
        </mesh>
      </group>
    )
  } else if (p.role === 'body') {
    body = (
      <mesh castShadow>
        <sphereGeometry args={[Math.max(r, size * 0.026), 48, 32]} />
        <PhysicalMaterial name="steel" envId={ctx.envId} quality={ctx.q} />
      </mesh>
    )
  } else if (p.role === 'particle' && ctx.engine === 'orbits') {
    const R = Math.max(r, size * 0.011)
    const dot = (
      <mesh>
        <sphereGeometry args={[R, 20, 14]} />
        <meshStandardMaterial color="#7fe8ff" emissive="#7fe8ff" emissiveIntensity={2.2} toneMapped={false} />
      </mesh>
    )
    body = (
      <Spin speed={0.5}>
        <Model name="satellite" scale={size * 0.022} fallback={dot} />
      </Spin>
    )
  } else if (p.role === 'particle') {
    const c = ROLE_COLOR.particle
    const R = p.px ? Math.max(r, size * 0.011) : r
    body = (
      <mesh>
        <sphereGeometry args={[R, 20, 14]} />
        <meshStandardMaterial color={c} emissive={c} emissiveIntensity={ctx.engine === 'gas' ? 0.9 : 2.2} roughness={0.35} toneMapped={ctx.engine === 'gas'} />
      </mesh>
    )
  } else if (p.role === 'wire') {
    body = (
      <mesh castShadow>
        <sphereGeometry args={[size * 0.009, 16, 12]} />
        <meshStandardMaterial color="#d79b5a" metalness={0.9} roughness={0.3} />
      </mesh>
    )
  } else {
    const R = Math.max(r, size * 0.007)
    body = (
      <>
        <mesh>
          <sphereGeometry args={[R, 16, 12]} />
          <meshBasicMaterial color={glow(ROLE_COLOR[p.role], 1.6)} toneMapped={false} />
        </mesh>
        {p.label && !ctx.texts.has(p.label) && <Label id={`mark-${p.label}-${p.center.join(',')}`} at={pos.clone().add(new THREE.Vector3(0, R * 2.2, 0))} text={p.label} color={ROLE_COLOR[p.role]} />}
      </>
    )
  }
  const trail = animated && ((ctx.engine === 'orbits' && p.role === 'particle') || (ctx.engine === 'pendulum' && p.role === 'body') || (ctx.engine === 'projectile' && p.role === 'particle')) && ctx.q.trails !== 'simplified'
  const tc = ctx.engine === 'orbits' ? '#7fe8ff' : ctx.engine === 'projectile' ? (launchColour(p.id) ?? '#9fd6ff') : '#9fd6ff'
  return (
    <group ref={ref} position={pos}>
      {trail ? (
        <Trail width={size * (ctx.engine === 'orbits' ? 0.12 : 0.08)} length={ctx.engine === 'orbits' ? 10 : 5} decay={1} attenuation={(w) => w * w} color={glow(tc, 2.2)}>
          {body}
        </Trail>
      ) : (
        body
      )}
    </group>
  )
}

function TextThing({ p, ctx, i }: { p: TextPrim; ctx: Ctx; i: number }) {
  const at = useMemo(() => ctx.m.v(p.at, ctx.layout.plane === 'floor' ? 0.06 : 0), [p, ctx.m, ctx.layout.plane])
  return <Label id={`text-${i}-${p.text}`} at={at} text={p.text} color={p.role === 'current' ? ROLE_COLOR.current : '#c8d3e0'} kind={p.role === 'current' ? 'component' : 'note'} />
}

function PolygonThing({ p, ctx }: { p: PolygonPrim; ctx: Ctx }) {
  const pts = useMemo(() => p.points.map((q) => ctx.m.v(q)), [p, ctx.m])
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints(pts)
    const idx: number[] = []
    for (let i = 1; i < pts.length - 1; i++) idx.push(0, i, i + 1)
    g.setIndex(idx)
    g.computeVertexNormals()
    return g
  }, [pts])
  const c = ROLE_COLOR[p.role]
  return (
    <>
      {p.fill && (
        <mesh geometry={geo}>
          <meshBasicMaterial color={c} transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
      <Line points={[...pts, pts[0]]} color={glow(c, 1.6)} lineWidth={1.5} toneMapped={false} />
    </>
  )
}

// --- set pieces ---------------------------------------------------------------------------------

/** A lens (glass, ground to shape) or a curved mirror, standing on the optical axis. */
function OpticalElement({ p, pts, ctx }: { p: LinePrim; pts: THREE.Vector3[]; ctx: Ctx }) {
  const a = pts[0]
  const b = pts[pts.length - 1]
  const centre = useMemo(() => a.clone().add(b).multiplyScalar(0.5), [a, b])
  const R = a.distanceTo(b) / 2
  const mirror = p.label.includes('mirror')
  const concave = p.label.includes('concave')
  const converging = !p.label.includes('diverging')
  const geo = useMemo(() => {
    const prof: THREE.Vector2[] = []
    const n = 28
    if (mirror) {
      // a thin spherical shell; the reflecting face curves towards the object when concave
      const Rc = R * 2.6
      const sag = (r: number) => (concave ? 1 : -1) * (Rc - Math.sqrt(Rc * Rc - r * r))
      const th = R * 0.07
      for (let i = 0; i <= n; i++) prof.push(new THREE.Vector2((R * i) / n, sag((R * i) / n)))
      for (let i = n; i >= 0; i--) prof.push(new THREE.Vector2((R * i) / n, sag((R * i) / n) - th))
    } else {
      const t0 = converging ? R * 0.2 : R * 0.04
      const te = converging ? R * 0.025 : R * 0.2
      const half = (r: number) => t0 + (te - t0) * (r / R) ** 2
      for (let i = 0; i <= n; i++) prof.push(new THREE.Vector2((R * i) / n, half((R * i) / n)))
      for (let i = n; i >= 0; i--) prof.push(new THREE.Vector2((R * i) / n, -half((R * i) / n)))
    }
    return new THREE.LatheGeometry(prof, 72)
  }, [R, mirror, concave, converging])
  useEffect(() => () => geo.dispose(), [geo])
  const full = ctx.q.materials === 'full'
  const base = useMemo(() => new THREE.Vector3(centre.x, Math.max(0.06, ctx.layout.lift - 0.32), centre.z), [centre, ctx.layout.lift])
  const foot = useMemo(() => new THREE.Vector3(centre.x, centre.y - R * 1.02, centre.z), [centre, R])
  return (
    <group>
      {/* the lathe's axis (y) is turned onto the optical axis (x); for a mirror its +y faces the object */}
      <mesh geometry={geo} position={centre} rotation-z={mirror ? Math.PI / 2 : -Math.PI / 2} castShadow>
        {mirror ? (
          <meshStandardMaterial color="#e6edf5" metalness={1} roughness={0.07} side={THREE.DoubleSide} />
        ) : full ? (
          <MeshTransmissionMaterial samples={6} resolution={512} transmission={1} thickness={R * 0.35} roughness={0.02} ior={1.5} chromaticAberration={0} anisotropicBlur={0.05} distortion={0} clearcoat={1} color="#eaf8ff" envMapIntensity={1.2} />
        ) : (
          <meshPhysicalMaterial color="#d6f3ff" roughness={0.03} metalness={0} clearcoat={1} transparent opacity={0.38} envMapIntensity={1.2} />
        )}
      </mesh>
      <mesh position={centre} rotation-y={Math.PI / 2}>
        <torusGeometry args={[R * 1.005, R * 0.012, 12, 96]} />
        <meshStandardMaterial color="#2b2e35" metalness={0.8} roughness={0.35} />
      </mesh>
      <Model name="lens_mount" position={centre} scale={R} />
      <Rod a={base} b={foot.clone().add(new THREE.Vector3(0, -R * 0.1, 0))} r={R * 0.035}>
        <PhysicalMaterial name="steel" envId={ctx.envId} quality={ctx.q} />
      </Rod>
      <Label id={`element-${p.label}`} at={centre.clone().add(new THREE.Vector3(0, R * 1.18, 0))} text={p.label} color="#9fe8ff" />
    </group>
  )
}

/** The optical bench: a rail under the principal axis, and a post holding the object. */
function Bench({ figure, ctx }: { figure: Figure; ctx: Ctx }) {
  const obj = figure.layers.find((x): x is LinePrim => x.kind === 'line' && x.id === 'object')
  const axis = figure.layers.find((x): x is LinePrim => x.kind === 'line' && x.role === 'axis')
  const railY = Math.max(0.06, ctx.layout.lift - 0.32)
  const ends = useMemo(() => (axis ? [ctx.m.v(axis.points[0]), ctx.m.v(axis.points[axis.points.length - 1])] : null), [axis, ctx.m])
  const objBase = useMemo(() => (obj ? ctx.m.v(obj.points[0]) : null), [obj, ctx.m])
  const element = figure.layers.find((x): x is LinePrim => x.kind === 'line' && x.id === 'element')
  const lensX = element ? ctx.m.v(element.points[0]).x : null
  if (!ends) return null
  const len = ends[1].x - ends[0].x
  const cx = (ends[0].x + ends[1].x) / 2
  const k = 2.8 // the rail's profile size in world units per metre of the model (a display size)
  const plainRail = (
    <mesh position={[0, -0.0225, 0]}>
      <boxGeometry args={[1, 0.045, 0.07]} />
      <PhysicalMaterial name="aluminium_brushed" envId={ctx.envId} quality={ctx.q} />
    </mesh>
  )
  return (
    <group>
      <Model name="bench_rail" position={[cx, railY + 0.045 * k, 0]} scale={[len * 1.02, k, k]} fallback={plainRail} />
      {[lensX, objBase?.x]
        .filter((x): x is number => x != null)
        .map((x) => (
          <Model key={x} name="bench_carriage" position={[x, railY + 0.045 * k, 0]} scale={k} />
        ))}
      {[ends[0].x + len * 0.04, ends[1].x - len * 0.04].map((x) => (
        <mesh key={x} position={[x, railY / 2, 0]} castShadow>
          <boxGeometry args={[0.08, railY, 0.3]} />
          <PhysicalMaterial name="graphite" envId={ctx.envId} quality={ctx.q} />
        </mesh>
      ))}
      {objBase && (
        <Rod a={new THREE.Vector3(objBase.x, railY + 0.09 * k, 0)} b={objBase} r={0.022}>
          <PhysicalMaterial name="steel" envId={ctx.envId} quality={ctx.q} />
        </Rod>
      )}
    </group>
  )
}

/**
 * A retort stand behind the swing plane: cast-iron base, steel rod and a boss clamp whose arm ends in a
 * bearing at the figure's pivot. Sizes are display sizes; the pivot comes from the figure.
 */
function Gantry({ pts, ctx }: { pts: THREE.Vector3[]; ctx: Ctx }) {
  const pivot = useMemo(() => pts[0].clone().add(pts[pts.length - 1]).multiplyScalar(0.5), [pts])
  const k = ctx.size * 0.45
  const arm = 0.22 * k
  const rodAt = useMemo(() => new THREE.Vector3(pivot.x, 0, pivot.z - arm), [pivot, arm])
  const top = pivot.y - 0.012 * k
  const plain = (
    <Rod a={new THREE.Vector3(0, 0, 0)} b={new THREE.Vector3(0, 1, 0)} r={0.0065}>
      <PhysicalMaterial name="steel" envId={ctx.envId} quality={ctx.q} />
    </Rod>
  )
  return (
    <group>
      <Model name="stand_base" position={rodAt} rotation-y={Math.PI / 2} scale={k} />
      <Model name="stand_rod" position={rodAt} scale={[k, top + 0.06 * k, k]} fallback={plain} />
      <Model name="boss_clamp" position={[pivot.x, top, rodAt.z]} rotation-y={-Math.PI / 2} scale={k} />
    </group>
  )
}

/** The projectile's level ground: a long field strip whose top is the figure's ground line, and the launch pad. */
function Field({ pts, ctx }: { pts: THREE.Vector3[]; ctx: Ctx }) {
  const a = pts[0]
  const b = pts[pts.length - 1]
  const depth = ctx.size * 0.16
  const h = Math.max(0.02, a.y)
  return (
    <group>
      <mesh position={[(a.x + b.x) / 2, a.y - h / 2, 0]} receiveShadow castShadow>
        <boxGeometry args={[b.x - a.x, h, depth]} />
        <meshStandardMaterial color="#1c3a2c" roughness={0.9} metalness={0.05} />
      </mesh>
      <mesh position={[(a.x + b.x) / 2, a.y + 0.002, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[b.x - a.x, depth * 0.06]} />
        <meshBasicMaterial color={glow('#7fe4ff', 0.9)} transparent opacity={0.5} toneMapped={false} />
      </mesh>
      <Model name="launch_pad" position={[ctx.m.v([0, 0]).x, a.y, 0]} scale={ctx.size * 0.05} />
    </group>
  )
}

/** A ceiling beam with a soft underside light (Atwood machine, ballistic pendulum). */
function Ceiling({ pts, ctx }: { pts: THREE.Vector3[]; ctx: Ctx }) {
  const a = pts[0]
  const b = pts[pts.length - 1]
  const w = b.x - a.x
  return (
    <group>
      <mesh position={[(a.x + b.x) / 2, a.y + 0.04, 0]} castShadow receiveShadow>
        <boxGeometry args={[w * 1.1, 0.08, ctx.size * 0.12]} />
        <PhysicalMaterial name="aluminium_brushed" envId={ctx.envId} quality={ctx.q} />
      </mesh>
      {[a.x - w * 0.02, b.x + w * 0.02].map((x) => (
        <Rod key={x} a={new THREE.Vector3(x, 0, 0)} b={new THREE.Vector3(x, a.y + 0.04, 0)} r={0.03}>
          <PhysicalMaterial name="graphite" envId={ctx.envId} quality={ctx.q} />
        </Rod>
      ))}
    </group>
  )
}

/** The ballistic pendulum's launcher, aimed along the projectile's path (display). */
function BallisticLauncher({ figure, ctx }: { figure: Figure; ctx: Ctx }) {
  const bullet = figure.layers.find((x): x is CirclePrim => x.kind === 'circle' && x.id === 'bullet')
  if (!bullet) return null
  const at = ctx.m.v([bullet.center[0] - 0.33, bullet.center[1]])
  return <Model name="launcher" position={at} scale={ctx.m.s} />
}

/** A mechanical vibration generator beside the string's driven end, as in Melde's experiment (decoration). */
function Vibrator({ at }: { at: THREE.Vector3 }) {
  return (
    <group position={at}>
      <mesh position={[0, 0.17, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.42, 0.34, 0.34]} />
        <meshPhysicalMaterial color="#2a2d33" roughness={0.45} clearcoat={0.4} />
      </mesh>
      <mesh position={[0, 0.17, 0.172]}>
        <circleGeometry args={[0.11, 40]} />
        <meshStandardMaterial color="#121418" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.17, 0.174]}>
        <ringGeometry args={[0.105, 0.125, 40]} />
        <meshStandardMaterial color="#9aa1ab" metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[0.13, 0.3, 0.172]}>
        <circleGeometry args={[0.018, 16]} />
        <meshBasicMaterial color={glow('#55e6a5', 2)} toneMapped={false} />
      </mesh>
      {[-0.14, 0.14].map((x) => (
        <mesh key={x} position={[x, 0.015, 0]}>
          <boxGeometry args={[0.08, 0.03, 0.3]} />
          <meshStandardMaterial color="#1b1d21" roughness={0.6} />
        </mesh>
      ))}
    </group>
  )
}

/** The string's two fixed ends: clamps on posts. */
function Clamps({ figure, ctx }: { figure: Figure; ctx: Ctx }) {
  const s = figure.layers.find((x): x is LinePrim => x.kind === 'line' && x.id === 'sum')
  const ends = useMemo(() => (s ? [ctx.m.v(s.points[0]), ctx.m.v(s.points[s.points.length - 1])] : []), [s, ctx.m])
  return (
    <group>
      {ends.map((e, i) => (
        <group key={i}>
          <Model
            name="string_clamp"
            position={e}
            rotation-y={i ? Math.PI : 0}
            scale={3}
            fallback={
              <mesh castShadow>
                <boxGeometry args={[0.04, 0.07, 0.07]} />
                <PhysicalMaterial name="steel" envId={ctx.envId} quality={ctx.q} />
              </mesh>
            }
          />
          <Rod a={new THREE.Vector3(e.x + (i ? 0.075 : -0.075), 0, e.z)} b={new THREE.Vector3(e.x + (i ? 0.075 : -0.075), e.y - 0.1, e.z)} r={0.03}>
            <PhysicalMaterial name="graphite" envId={ctx.envId} quality={ctx.q} />
          </Rod>
          <mesh position={[e.x + (i ? 0.075 : -0.075), 0.02, e.z]} receiveShadow castShadow>
            <cylinderGeometry args={[0.16, 0.18, 0.04, 32]} />
            <PhysicalMaterial name="graphite" envId={ctx.envId} quality={ctx.q} />
          </mesh>
          {i === 0 && <Vibrator at={new THREE.Vector3(e.x - 0.5, 0, e.z)} />}
        </group>
      ))}
    </group>
  )
}

/** A thin glass cell holding a two-dimensional gas: the molecules move in its mid-plane. */
function GlassCell({ pts, ctx }: { pts: THREE.Vector3[]; ctx: Ctx }) {
  const box = useMemo(() => new THREE.Box3().setFromPoints(pts), [pts])
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  const depth = ctx.size * 0.12
  const geo = useMemo(() => new THREE.BoxGeometry(size.x, size.y, depth), [size.x, size.y, depth])
  const edges = useMemo(() => new THREE.EdgesGeometry(geo), [geo])
  const full = ctx.q.materials === 'full'
  return (
    <group position={centre}>
      <mesh geometry={geo}>
        {full ? (
          <MeshTransmissionMaterial samples={4} resolution={512} transmission={1} thickness={0.04} roughness={0.08} ior={1.45} chromaticAberration={0} distortion={0} color="#e4f1ff" />
        ) : (
          <meshPhysicalMaterial color="#cfe8ff" roughness={0.06} transparent opacity={0.12} depthWrite={false} side={THREE.DoubleSide} />
        )}
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color="#3a3f48" />
      </lineSegments>
      <mesh position={[0, -size.y / 2 - 0.05, 0]} castShadow receiveShadow>
        <boxGeometry args={[size.x * 1.08, 0.1, depth * 1.6]} />
        <PhysicalMaterial name="aluminium_brushed" envId={ctx.envId} quality={ctx.q} />
      </mesh>
      <Rod a={new THREE.Vector3(0, -centre.y, 0)} b={new THREE.Vector3(0, -size.y / 2 - 0.1, 0)} r={0.05}>
        <PhysicalMaterial name="graphite" envId={ctx.envId} quality={ctx.q} />
      </Rod>
    </group>
  )
}

/** The circuit board the components sit on. */
function Board({ figure, ctx }: { figure: Figure; ctx: Ctx }) {
  const [[x0, y0], [x1, y1]] = figure.axes.bounds
  const a = ctx.m.v([x0, y0])
  const b = ctx.m.v([x1, y1])
  return (
    <group position={[(a.x + b.x) / 2, ctx.layout.lift - 0.04, (a.z + b.z) / 2]}>
      {/* a grey plastic circuit baseboard, like a school electricity kit */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[Math.abs(b.x - a.x) * 1.04, 0.06, Math.abs(b.z - a.z) * 1.08]} />
        <meshPhysicalMaterial color="#d4d8de" roughness={0.55} clearcoat={0.2} />
      </mesh>
      <mesh position={[0, -0.035, 0]} receiveShadow>
        <boxGeometry args={[Math.abs(b.x - a.x) * 1.08, 0.04, Math.abs(b.z - a.z) * 1.12]} />
        <meshStandardMaterial color="#3a3f48" roughness={0.6} />
      </mesh>
    </group>
  )
}

/** A planet: a procedural surface with an atmosphere glow (decoration; its size is the figure's). */
function Planet({ radius }: { radius: number }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 512
    c.height = 256
    const g = c.getContext('2d')!
    const grad = g.createLinearGradient(0, 0, 0, 256)
    grad.addColorStop(0, '#d8ecff')
    grad.addColorStop(0.12, '#2f6db8')
    grad.addColorStop(0.5, '#1d4f96')
    grad.addColorStop(0.88, '#2f6db8')
    grad.addColorStop(1, '#d8ecff')
    g.fillStyle = grad
    g.fillRect(0, 0, 512, 256)
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(${60 + rnd() * 50}, ${120 + rnd() * 60}, ${70 + rnd() * 30}, 0.85)`
      g.beginPath()
      g.ellipse(rnd() * 512, 50 + rnd() * 156, 14 + rnd() * 46, 8 + rnd() * 26, rnd() * 3, 0, Math.PI * 2)
      g.fill()
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(255,255,255,0.25)'
      g.fillRect(rnd() * 512, rnd() * 256, 30 + rnd() * 90, 2 + rnd() * 3)
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])
  useEffect(() => () => tex.dispose(), [tex])
  const spin = useRef<THREE.Mesh>(null)
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * 0.08
  })
  const atmosphere = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        uniforms: { uColor: { value: new THREE.Color('#5fb8ff') } },
        vertexShader: /* glsl */ `
          varying vec3 vN; varying vec3 vView;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vN = normalize(mat3(modelMatrix) * normal);
            vView = normalize(cameraPosition - w.xyz);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; varying vec3 vN; varying vec3 vView;
          void main() {
            float f = pow(1.0 - abs(dot(vN, vView)), 2.0);
            gl_FragColor = vec4(uColor * 1.6, f * 0.9);
          }`,
      }),
    [],
  )
  return (
    <group>
      <mesh ref={spin} castShadow>
        <sphereGeometry args={[radius, 64, 40]} />
        <meshStandardMaterial map={tex} roughness={0.7} metalness={0} />
      </mesh>
      <mesh material={atmosphere}>
        <sphereGeometry args={[radius * 1.12, 48, 32]} />
      </mesh>
    </group>
  )
}

// --- circuit components -------------------------------------------------------------------------


/** An analog meter: a dark case with a white dial printed with its scale and letter. No needle: the reading
 *  is the engine's, shown on the label. */
function Meter({ r, letter }: { r: number; letter: string }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 192
    const g = c.getContext('2d')!
    g.fillStyle = '#f6f4ee'
    g.fillRect(0, 0, 256, 192)
    g.strokeStyle = '#1b1d21'
    g.lineWidth = 3
    g.beginPath()
    g.arc(128, 170, 120, Math.PI * 1.15, Math.PI * 1.85)
    g.stroke()
    for (let i = 0; i <= 20; i++) {
      const t = Math.PI * 1.15 + (Math.PI * 0.7 * i) / 20
      const l = i % 5 === 0 ? 18 : 9
      g.beginPath()
      g.moveTo(128 + Math.cos(t) * 120, 170 + Math.sin(t) * 120)
      g.lineTo(128 + Math.cos(t) * (120 - l), 170 + Math.sin(t) * (120 - l))
      g.stroke()
    }
    g.fillStyle = '#c7322b'
    g.font = 'bold 54px sans-serif'
    g.textAlign = 'center'
    g.fillText(letter, 128, 150)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [letter])
  useEffect(() => () => tex.dispose(), [tex])
  return (
    <group>
      <mesh castShadow>
        <boxGeometry args={[r * 4.4, r * 1.6, r * 3.4]} />
        <meshPhysicalMaterial color="#25282e" roughness={0.45} clearcoat={0.4} />
      </mesh>
      <mesh position={[0, r * 0.81, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[r * 3.8, r * 2.85]} />
        <meshStandardMaterial map={tex} roughness={0.35} />
      </mesh>
    </group>
  )
}

function Part({ c, ctx }: { c: ComponentPrim; ctx: Ctx }) {
  const z = ctx.layout.plane === 'floor' ? 0.06 : 0
  const a = useMemo(() => ctx.m.v(c.a, z), [c, ctx.m, z])
  const b = useMemo(() => ctx.m.v(c.b, z), [c, ctx.m, z])
  const { mid, quat, len } = useMemo(() => {
    const d = b.clone().sub(a)
    return { mid: a.clone().add(b).multiplyScalar(0.5), quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.clone().normalize()), len: d.length() }
  }, [a, b])
  const body = Math.min(len * 0.55, 0.62)
  const r = Math.min(len * 0.1, 0.085)
  const lead = (x: number) => mid.clone().add(new THREE.Vector3(x, 0, 0).applyQuaternion(quat))
  const copper = <meshStandardMaterial color="#c98a4b" metalness={0.85} roughness={0.32} />
  const bands = c.type === 'resistor' ? colourCode(c.value) : null
  const labelAt = useMemo(() => mid.clone().add(new THREE.Vector3(0, r * 3.2, 0)), [mid, r])
  const cellFallback = (
    <mesh rotation-z={Math.PI / 2}>
      <cylinderGeometry args={[r * 1.35, r * 1.35, body, 32]} />
      <meshPhysicalMaterial color="#1b2430" roughness={0.35} metalness={0.4} clearcoat={0.8} />
    </mesh>
  )
  let shape: ReactElement
  switch (c.type) {
    case 'cell':
      shape = <Model name="battery" scale={[body * 1.05, body * 1.45, body * 1.45]} fallback={cellFallback} />
      break
    case 'lamp':
      shape = (
        <group>
          <mesh>
            <sphereGeometry args={[r * 2, 32, 20]} />
            <meshPhysicalMaterial color="#fff6dc" roughness={0.05} transmission={ctx.q.materials === 'full' ? 0.9 : 0} transparent opacity={0.5} />
          </mesh>
          <mesh>
            <sphereGeometry args={[r * 0.6, 16, 12]} />
            <meshBasicMaterial color={glow('#ffd27a', 3)} toneMapped={false} />
          </mesh>
          {/* screw base and holder */}
          <mesh position={[0, -r * 2.15, 0]}>
            <cylinderGeometry args={[r * 0.75, r * 0.75, r * 0.7, 24]} />
            <meshStandardMaterial color="#c0c6ce" metalness={1} roughness={0.3} />
          </mesh>
          <mesh position={[0, -r * 2.8, 0]} castShadow>
            <cylinderGeometry args={[r * 1.5, r * 1.7, r * 0.7, 32]} />
            <meshStandardMaterial color="#1f2227" roughness={0.5} />
          </mesh>
        </group>
      )
      break
    case 'ammeter':
    case 'voltmeter':
      shape = <Meter r={r} letter={c.type === 'ammeter' ? 'A' : 'V'} />
      break
    case 'capacitor':
      shape = (
        <group>
          {[-1, 1].map((k) => (
            <mesh key={k} position={[k * r * 0.5, 0, 0]} castShadow>
              <boxGeometry args={[r * 0.25, r * 3, r * 3]} />
              <meshStandardMaterial color="#b9c2cc" metalness={0.9} roughness={0.25} />
            </mesh>
          ))}
        </group>
      )
      break
    default:
      shape = (
        <group>
          <mesh rotation-z={Math.PI / 2} castShadow>
            <capsuleGeometry args={[r, body - 2 * r, 8, 24]} />
            <meshPhysicalMaterial color="#d8c3a0" roughness={0.45} clearcoat={0.4} />
          </mesh>
          {bands?.map((col, i) => (
            <mesh key={i} position={[-body * 0.3 + i * body * (i === 3 ? 0.2 : 0.14), 0, 0]} rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[r * 1.04, r * 1.04, body * 0.07, 24]} />
              <meshStandardMaterial color={col} roughness={0.5} metalness={col === '#c9a640' ? 0.7 : 0} />
            </mesh>
          ))}
        </group>
      )
  }
  const half = c.type === 'cell' ? body / 2 + r * 0.5 : c.type === 'ammeter' || c.type === 'voltmeter' || c.type === 'lamp' ? r * 2 : c.type === 'capacitor' ? r * 0.6 : body / 2
  return (
    <group>
      <Rod a={a} b={lead(-half)} r={ctx.size * 0.0045}>
        {copper}
      </Rod>
      <Rod a={lead(half)} b={b} r={ctx.size * 0.0045}>
        {copper}
      </Rod>
      <group position={mid} quaternion={quat}>
        {shape}
      </group>
      <Label id={`part-${c.id}`} at={labelAt} text={`${c.label} ${c.value}`} color="#f4f7fb" kind="component" html={`<span class="lv">${esc(c.value)}</span><span class="lc">${esc(c.label)}</span>`} />
    </group>
  )
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)

/** Frame entries that aren't primitives: charge carriers flowing through a circuit. They step, as in the 2D view. */
function FreeDots({ ids, ctx }: { ids: string[]; ctx: Ctx }) {
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const slots = useMemo(() => ids.flatMap((id) => (ctx.frame.now[id] ?? []).map((_, k) => ({ id, k }))), [ids, ctx.frame])
  useFrame(() => {
    slots.forEach((s, i) => {
      const mesh = refs.current[i]
      const pt = ctx.frame.now[s.id]?.[s.k]
      if (!mesh) return
      mesh.visible = !!pt
      if (pt) ctx.m.set(mesh.position, pt, ctx.layout.plane === 'floor' ? 0.06 : 0)
    })
  })
  return (
    <group>
      {slots.map((s, i) => (
        <mesh key={`${s.id}-${s.k}`} ref={(el) => void (refs.current[i] = el)}>
          <sphereGeometry args={[ctx.size * 0.009, 14, 10]} />
          <meshBasicMaterial color={glow(ROLE_COLOR.current, 3)} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

/** A slow, constant turn (decoration). */
function Spin({ speed, children }: { speed: number; children: ReactElement }) {
  const g = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (g.current) g.current.rotation.y += dt * speed
  })
  return <group ref={g}>{children}</group>
}

preloadModels(['bench_rail', 'bench_carriage', 'lens_mount', 'stand_base', 'stand_rod', 'boss_clamp', 'string_clamp', 'satellite', 'battery', 'pulley', 'mass_hanger', 'launcher', 'launch_pad'])

// --- the scene ----------------------------------------------------------------------------------

/** Plays the engine's frames (on the figure's own timing) into a shared ref, before anything reads it. */
function AnimDriver({ anim, playing, frame }: { anim: Figure['animation']; playing: boolean; frame: FrameStore }) {
  const u = useRef(0)
  const dur = animDuration(anim)
  useFrame((_, dt) => {
    if (!anim) return
    if (playing) u.current = anim.loop ? (u.current + Math.min(dt, 0.1) / dur) % 1 : Math.min(1, u.current + Math.min(dt, 0.1) / dur)
    frame.show(frameAt(anim, u.current))
  })
  return null
}

/** Points the camera at the experiment whenever the scene is refitted (the student can then orbit freely). */
function CameraRig({ centre, size, view, fit }: { centre: THREE.Vector3; size: number; view: [number, number, number]; fit: Fit }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
  useEffect(() => {
    const k = size * Math.min(2, Math.max(1, (1.55 / aspect) ** 0.65)) // a portrait canvas sees less across, so stand further back
    camera.position.set(centre.x + view[0] * k, centre.y + view[1] * k, centre.z + view[2] * k)
    camera.lookAt(centre)
    if (controls) {
      controls.target.copy(centre)
      controls.update()
    }
  }, [camera, controls, centre, size, view, fit, aspect])
  return null
}

/** The showreel camera: a slow sway around the experiment and a gentle push in. Presentation only. */
function CinemaCamera({ centre, size, view }: { centre: THREE.Vector3; size: number; view: [number, number, number] }) {
  const camera = useThree((s) => s.camera)
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
  const v = useMemo(() => new THREE.Vector3(), [])
  const canvas = useThree((s) => s.size)
  // on wide screens the experiment sits to the right of the title (a framing shift, not a camera move)
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    if (aspect > 1.25) cam.setViewOffset(canvas.width, canvas.height, -canvas.width * 0.17, 0, canvas.width, canvas.height)
    else cam.clearViewOffset()
    cam.updateProjectionMatrix()
  }, [camera, aspect, canvas.width, canvas.height])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const k = size * Math.min(2, Math.max(1, (1.55 / aspect) ** 0.65)) * (1.12 - 0.12 * Math.min(1, t / 9))
    v.set(view[0], view[1], view[2]).applyAxisAngle(Y, Math.sin(t * 0.16) * 0.42 - 0.12)
    camera.position.set(centre.x + v.x * k, centre.y + v.y * k, centre.z + v.z * k)
    camera.lookAt(centre)
  })
  return null
}

const TIERS: QualityTier[] = ['low', 'medium', 'high']

/** Where a figure sits in its own lab: its fitted scale, centre, size and preferred view. */
export function figureFrame(figure: Figure, fit?: Fit) {
  const layout = layoutFor(figure.engine)
  const f = fit ?? fitFor(figure, layout)
  const m = makeMapper(f, layout)
  const size = Math.max((f.x1 - f.x0) * f.sx, (f.y1 - f.y0) * f.sy)
  const centre = m.v([(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2])
  return { layout, fit: f, m, size, centre }
}

/**
 * Everything a figure draws (set pieces, primitives, moving parts), without the canvas, lights or camera:
 * the lab page and the homepage universe both use it.
 */
export function FigureContent({ figure, fit, playing = true, quality }: { figure: Figure; fit?: Fit; playing?: boolean; quality: QualitySettings }) {
  const { layout, m, size } = useMemo(() => figureFrame(figure, fit), [figure, fit])
  const frame = useMemo(() => new FrameStore(figure.animation ? frameAt(figure.animation, 0) : {}), [figure.animation])
  const animated = useMemo(() => new Set(figure.animation ? Object.keys(figure.animation.frames[0] ?? {}) : []), [figure.animation])
  const primIds = new Set(figure.layers.map((p) => p.id).filter(Boolean))
  const freeIds = [...animated].filter((id) => !primIds.has(id))
  const texts = new Set(figure.layers.flatMap((p) => (p.kind === 'text' ? [p.text] : [])))
  const engine = figure.engine
  const ctx: Ctx = { engine, layout, m, size, q: quality, envId: layout.env, frame, animated, texts }
  return (
    <>
      <AnimDriver anim={figure.animation} playing={playing} frame={frame} />
      {engine === 'optics' && <Bench figure={figure} ctx={ctx} />}
      {engine === 'waves' && <Clamps figure={figure} ctx={ctx} />}
      {engine === 'circuits' && <Board figure={figure} ctx={ctx} />}
      {engine === 'ballistic' && <BallisticLauncher figure={figure} ctx={ctx} />}
      {figure.layers.map((p, i) => {
        const key = `${p.kind}-${p.id || i}`
        switch (p.kind) {
          case 'line':
            return <LineThing key={key} p={p} ctx={ctx} />
          case 'circle':
            return <CircleThing key={key} p={p} ctx={ctx} />
          case 'polygon':
            return <PolygonThing key={key} p={p} ctx={ctx} />
          case 'text':
            return <TextThing key={key} p={p} ctx={ctx} i={i} />
          case 'component':
            return <Part key={key} c={p} ctx={ctx} />
        }
      })}
      {freeIds.length > 0 && <FreeDots ids={freeIds} ctx={ctx} />}
    </>
  )
}

/**
 * cinematic: the homepage showreel (no labels, no mouse control, a slow camera move);
 * paused: stops rendering altogether (the showreel scrolled out of view).
 */
export function Figure3D({ figure, playing = true, cinematic = false, paused = false }: { figure: Figure; playing?: boolean; cinematic?: boolean; paused?: boolean }) {
  const engine = figure.engine
  const layout = useMemo(() => layoutFor(engine), [engine])
  // the scale is kept while the figure still fits (React's "adjust state while rendering" pattern)
  const [held, setHeld] = useState(() => ({ figure, fit: fitFor(figure, layout) }))
  let fit = held.fit
  if (held.figure !== figure) {
    fit = stillFits(held.fit, figure) ? held.fit : fitFor(figure, layout)
    setHeld({ figure, fit })
  }
  const [quality, setQuality] = useState<QualityTier>('high')
  const registry = useMemo(() => createLabelRegistry(), [])
  const { size, centre } = useMemo(() => figureFrame(figure, fit), [figure, fit])
  const q = QUALITY[quality]
  const floor = new THREE.Vector3(centre.x, 0, centre.z)

  const fx: ReactElement[] = [...occlusion(q, size)]
  if (q.bloom > 0) fx.push(<Bloom key="bloom" mipmapBlur luminanceThreshold={POST.bloomThreshold} luminanceSmoothing={POST.bloomSmoothing} intensity={q.bloom * 1.25} />)
  fx.push(<Vignette key="vig" offset={POST.vignette.offset} darkness={POST.vignette.darkness} />)
  fx.push(<ToneMapping key="tm" mode={ToneMappingMode.AGX} />)
  fx.push(...antialias(q))

  return (
    <div className="stage3d fig3d" data-engine={engine}>
      <Canvas frameloop={paused ? 'never' : 'always'} shadows={q.softShadows ? 'variance' : true} dpr={capDpr(q.dpr)} camera={{ fov: 35, near: 0.01, far: 400, position: [centre.x + layout.view[0] * size, centre.y + layout.view[1] * size, centre.z + layout.view[2] * size] }} gl={{ antialias: true }}>
        <LabelContext.Provider value={registry}>
          <PerformanceMonitor onDecline={() => setQuality((t) => TIERS[Math.max(0, TIERS.indexOf(t) - 1)])} flipflops={2} />
          {/* the same warm desk-and-window room as the explainers, scaled to this equipment */}
          <color attach="background" args={[ROOM_BACKGROUND]} />
          <StudioReflections />
          <DeskRoom scale={size / 40} at={[floor.x, floor.y, floor.z]} extent={size * 1.5} />
          <ContactShadows position={[centre.x, 0.003, centre.z]} scale={size * 3} blur={2.6} opacity={0.55} far={size} resolution={quality === 'high' ? 1024 : 512} frames={quality === 'low' ? 1 : Infinity} />

          <FigureContent figure={figure} fit={fit} playing={playing} quality={q} />

          {cinematic ? (
            <CinemaCamera centre={centre} size={size} view={layout.view} />
          ) : (
            <>
              <OrbitControls makeDefault enableDamping dampingFactor={0.08} minDistance={size * 0.45} maxDistance={size * 4} maxPolarAngle={Math.PI * 0.495} target={centre} />
              <CameraRig centre={centre} size={size} view={layout.view} fit={fit} />
            </>
          )}
          <LabelProjector />
          <EffectComposer key={quality} multisampling={q.multisampling}>
            {fx}
          </EffectComposer>
        </LabelContext.Provider>
      </Canvas>
      {!cinematic && <LabelLayer registry={registry} />}
    </div>
  )
}
