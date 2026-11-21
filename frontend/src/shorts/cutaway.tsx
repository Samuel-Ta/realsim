// Building blocks for the Shorts: real-looking parts that can be cut in half, Infinite Desk style.
//
// A part is a closed cross-section (radius, height) spun around its axis. The kept half sits on the
// local +x side with its flat cut face in the x = 0 plane (facing -x); the other half can slide away and
// fade, revealing the inside. Turn the part's group so that local -x faces the camera.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'

export type P = [r: number, y: number]

/** Round every corner of a closed polygon a little, so the spun surface catches light on its edges. */
export function bevel(poly: P[], r = 0.02, segs = 2): P[] {
  const out: P[] = []
  const n = poly.length
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n]
    const b = poly[i]
    const c = poly[(i + 1) % n]
    const la = Math.hypot(a[0] - b[0], a[1] - b[1])
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1])
    const k = Math.min(r, la * 0.45, lc * 0.45)
    if (k <= 1e-5) {
      out.push(b)
      continue
    }
    const pa: P = [b[0] + ((a[0] - b[0]) / la) * k, b[1] + ((a[1] - b[1]) / la) * k]
    const pc: P = [b[0] + ((c[0] - b[0]) / lc) * k, b[1] + ((c[1] - b[1]) / lc) * k]
    for (let s = 0; s <= segs; s++) {
      const t = s / segs
      // quadratic curve through the corner
      const x = (1 - t) * (1 - t) * pa[0] + 2 * (1 - t) * t * b[0] + t * t * pc[0]
      const y = (1 - t) * (1 - t) * pa[1] + 2 * (1 - t) * t * b[1] + t * t * pc[1]
      out.push([Math.max(0, x), y])
    }
  }
  return out
}

/** A rectangle in (r, y): a ring (inner > 0) or a solid disc/rod (inner = 0). */
export const ring = (inner: number, outer: number, y0: number, y1: number): P[] =>
  inner > 0
    ? [
        [inner, y0],
        [outer, y0],
        [outer, y1],
        [inner, y1],
      ]
    : [
        [0, y0],
        [outer, y0],
        [outer, y1],
        [0, y1],
      ]

function capGeometry(poly: P[], side: 1 | -1) {
  // the cut face in the x = 0 plane: u = z (= ±r), v = y
  const s = new THREE.Shape(poly.map(([r, y]) => new THREE.Vector2(side * r, y)))
  const g = new THREE.ShapeGeometry(s)
  g.rotateY(-Math.PI / 2) // shape x -> world z, normal -> -x
  return g
}

function halfGeometry(poly: P[], start: number, segments: number) {
  const pts = [...poly, poly[0]].map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y))
  return new THREE.LatheGeometry(pts, segments, start, Math.PI)
}

export interface CutState {
  [key: string]: number
}

/**
 * One part, cut in half. `cut` names the value in `live` (0 = whole, 1 = the front half has slid away).
 * When `cut` is omitted the part is always shown whole.
 */
export function CutPart({ poly, mat, live, cut, slide = 1, segments = 64, round = 0.015, cast = true }: { poly: P[]; mat: THREE.Material; live?: CutState; cut?: string; slide?: number; segments?: number; round?: number; cast?: boolean }) {
  const shape = useMemo(() => (round > 0 ? bevel(poly, round) : poly), [poly, round])
  const geo = useMemo(
    () => ({
      kept: halfGeometry(shape, 0, segments),
      gone: halfGeometry(shape, Math.PI, segments),
      capA: capGeometry(shape, 1),
      capB: capGeometry(shape, -1),
    }),
    [shape, segments],
  )
  const fade = useMemo(() => {
    const m = mat.clone()
    m.transparent = true
    return m
  }, [mat])
  // a freshly cut metal face is satin, not a mirror: it shows its colour from any angle
  const face = useMemo(() => {
    const m = mat as THREE.MeshPhysicalMaterial
    if (!(m.metalness > 0.5)) return mat
    const c = m.clone()
    c.metalness = 0.55
    c.roughness = Math.max(0.42, m.roughness)
    c.color = m.color.clone().multiplyScalar(1.12)
    return c
  }, [mat])
  const gone = useRef<THREE.Group>(null)
  const caps = useRef<THREE.Group>(null)
  const baseOpacity = (mat as THREE.MeshStandardMaterial).opacity ?? 1
  useFrame(() => {
    const k = cut && live ? live[cut] ?? 0 : 0
    if (gone.current) {
      gone.current.visible = k < 0.995
      gone.current.position.set(-k * slide, k * slide * 0.35, 0)
      fade.opacity = baseOpacity * (1 - k) ** 1.5
      fade.depthWrite = k < 0.05
    }
    if (caps.current) caps.current.visible = k > 0.005
  })
  return (
    <group>
      <mesh geometry={geo.kept} material={mat} castShadow={cast} receiveShadow />
      <group ref={caps}>
        <mesh geometry={geo.capA} material={face} receiveShadow />
        <mesh geometry={geo.capB} material={face} receiveShadow />
      </group>
      <group ref={gone}>
        <mesh geometry={geo.gone} material={fade} castShadow={cast} receiveShadow />
        <mesh geometry={geo.capA} material={fade} />
        <mesh geometry={geo.capB} material={fade} />
      </group>
    </group>
  )
}

/** A rotation that sends local x and y to the given world directions. */
export function basis(xTo: [number, number, number], yTo: [number, number, number]) {
  const x = new THREE.Vector3(...xTo).normalize()
  const y = new THREE.Vector3(...yTo).normalize()
  const z = new THREE.Vector3().crossVectors(x, y)
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
}

// ---------- textures, drawn once ----------

function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, seed = 7, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  draw(g, rng(seed))
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

const speckle = (base: string, dots: string[], n: number, size = 1.6) => (g: CanvasRenderingContext2D, r: () => number) => {
  g.fillStyle = base
  g.fillRect(0, 0, 512, 512)
  for (let i = 0; i < n; i++) {
    g.fillStyle = dots[Math.floor(r() * dots.length)]
    g.globalAlpha = 0.25 + r() * 0.5
    const s = size * (0.4 + r())
    g.fillRect(r() * 512, r() * 512, s, s)
  }
  g.globalAlpha = 1
}

let cache: ReturnType<typeof makeTextures> | null = null
function makeTextures() {
  const oak = tex(2048, 1024, (g, r) => {
    // warm oak: long grain with soft growth rings
    g.fillStyle = '#c9a27a'
    g.fillRect(0, 0, 2048, 1024)
    for (let i = 0; i < 520; i++) {
      const y = r() * 1024
      const amp = 4 + r() * 18
      const f = 0.002 + r() * 0.004
      const ph = r() * 10
      g.strokeStyle = r() < 0.5 ? 'rgba(120,78,44,0.16)' : 'rgba(236,204,160,0.18)'
      g.lineWidth = 0.6 + r() * 2.4
      g.beginPath()
      for (let x = 0; x <= 2048; x += 16) {
        const yy = y + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1 + ph) * amp * 0.25
        if (x === 0) g.moveTo(x, yy)
        else g.lineTo(x, yy)
      }
      g.stroke()
    }
    // planks
    for (let k = 1; k < 4; k++) {
      g.fillStyle = 'rgba(70,44,24,0.35)'
      g.fillRect(0, k * 256 - 1, 2048, 2)
    }
  }, 11)
  const plaster = tex(512, 512, speckle('#e8ddcf', ['#d9ccbb', '#f3ebe0', '#cfc1ae'], 9000, 2.4), 5)
  const zinc = tex(512, 512, speckle('#b9bcc0', ['#8e9297', '#e2e4e6', '#a3a6aa'], 16000, 2.2), 3)
  const mno2 = tex(512, 512, speckle('#2b2b2d', ['#1a1a1b', '#46464a', '#38383b'], 16000, 2.2), 4)
  const label = tex(1024, 512, (g) => {
    g.fillStyle = '#16233f'
    g.fillRect(0, 0, 1024, 512)
    // a copper band at the positive end (top of the texture = top of the cell)
    const grad = g.createLinearGradient(0, 0, 0, 140)
    grad.addColorStop(0, '#b8693a')
    grad.addColorStop(1, '#e09a62')
    g.fillStyle = grad
    g.fillRect(0, 0, 1024, 140)
    g.fillStyle = '#f5efe6'
    g.font = '600 64px Jost, Arial, sans-serif'
    g.textAlign = 'center'
    for (const x of [256, 768]) {
      g.save()
      g.translate(x, 330)
      g.rotate(-Math.PI / 2)
      g.fillText('1.5 V', 0, 22)
      g.restore()
    }
    g.font = '500 34px Jost, Arial, sans-serif'
    g.fillStyle = '#c9d2e4'
    for (const x of [130, 642]) {
      g.save()
      g.translate(x, 330)
      g.rotate(-Math.PI / 2)
      g.fillText('ALKALINE  ·  D', 0, 12)
      g.restore()
    }
  }, 1)
  return { oak, plaster, zinc, mno2, label }
}
export const textures = () => (cache ??= makeTextures())

// ---------- materials ----------

let mats: ReturnType<typeof makeMaterials> | null = null
function makeMaterials() {
  const t = textures()
  const std = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, ...o })
  return {
    steel: std({ color: '#c9cdd2', metalness: 1, roughness: 0.22 }),
    brass: std({ color: '#d9a74a', metalness: 1, roughness: 0.24 }),
    copper: std({ color: '#e08a5a', metalness: 1, roughness: 0.3 }),
    tungsten: std({ color: '#8f8a84', metalness: 1, roughness: 0.35 }),
    zinc: std({ color: '#ffffff', map: t.zinc, roughness: 0.85, metalness: 0.15 }),
    mno2: std({ color: '#ffffff', map: t.mno2, roughness: 0.95 }),
    paper: std({ color: '#efe9dc', roughness: 0.9 }),
    nylon: std({ color: '#f1efe8', roughness: 0.45, sheen: 0.3 }),
    ceramic: std({ color: '#f4f1ea', roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
    blackGlass: std({ color: '#141414', roughness: 0.2 }),
    redPvc: std({ color: '#b3261e', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
    blackPvc: std({ color: '#1d1d1f', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
    slate: std({ color: '#2f3135', roughness: 0.62 }),
    ebony: std({ color: '#151312', roughness: 0.3, clearcoat: 0.6 }),
    oakBlock: std({ color: '#ffffff', map: t.oak, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35 }),
    label: std({ map: t.label, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.2, side: THREE.FrontSide }),
    glass: std({ color: '#ffffff', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, depthWrite: false, specularIntensity: 1 }),
    rubber: std({ color: '#262626', roughness: 0.85 }),
  }
}
export const materials = () => (mats ??= makeMaterials())
