// Built films, template "same experiment, different worlds": four stations on the desk, each topped by a
// globe of its world, each running the same experiment: a block on a spring balance, a dropped ball, a
// pendulum, or a little jumper. Which worlds, which experiment and every number come from the worlds engine
// (via the film builder or the live lab); the scene only draws them. Units are centimetres.
//
// Scene values (all numbers): exp (0 weight, 1 fall, 2 pendulum, 3 jump), w0..w3 (world index in WORLD_KEYS),
// g0..g3 (m/s²), r0..r3 (the result: N, s, s or m), a0..a3 (jump: time in the air, s), run (0 → 1 starts the
// experiment), n0..n3 (show each world's number), liveMode (the lab: everything runs and shows).

import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useReal } from './real'
import type { BuiltFilm } from '../api'
import { materials, type CutState } from './cutaway'
import { Studio } from './studio'
import type { ShortDef, Shot, V3 } from './types'

/** The same order as the engine's (backend engines/worlds.py ORDER). */
export const WORLD_KEYS = ['mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const
const NAME: Record<string, string> = { mercury: 'Mercury', venus: 'Venus', earth: 'Earth', moon: 'Moon', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn', uranus: 'Uranus', neptune: 'Neptune', pluto: 'Pluto' }
const EXPS = ['weight', 'fall', 'pendulum', 'jump'] as const

const XS = [-33, -11, 11, 33]
const SLOW_FALL = 1.5
const ARM_Y = 38
const GLOBE_Y = 47.5
const GLOBE_R = 5
const PLINTH_TOP = 1.2

// ---------- globes: each world's look, painted once into a texture ----------

function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

function paint(key: string): THREE.CanvasTexture {
  const W = 512
  const H = 256
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  const r = rng(key.length * 977 + key.charCodeAt(0) * 31)
  const fill = (col: string) => {
    g.fillStyle = col
    g.fillRect(0, 0, W, H)
  }
  const blobs = (n: number, cols: string[], rmin: number, rmax: number, alpha = 1, band = [0.1, 0.9]) => {
    g.globalAlpha = alpha
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[Math.floor(r() * cols.length)]
      const x = r() * W
      const y = (band[0] + r() * (band[1] - band[0])) * H
      const rad = rmin + r() * (rmax - rmin)
      for (const dx of [-W, 0, W]) {
        g.beginPath()
        g.ellipse(x + dx, y, rad * (1.2 + r() * 0.8), rad, r() * Math.PI, 0, Math.PI * 2)
        g.fill()
      }
    }
    g.globalAlpha = 1
  }
  const craters = (n: number, dark: string, light: string, rmax: number) => {
    for (let i = 0; i < n; i++) {
      const x = r() * W
      const y = (0.08 + r() * 0.84) * H
      const rad = 1.5 + r() * r() * rmax
      g.fillStyle = dark
      g.globalAlpha = 0.5
      g.beginPath()
      g.arc(x, y, rad, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = light
      g.globalAlpha = 0.55
      g.lineWidth = Math.max(1, rad * 0.25)
      g.beginPath()
      g.arc(x - rad * 0.15, y - rad * 0.15, rad, Math.PI * 0.9, Math.PI * 1.7)
      g.stroke()
    }
    g.globalAlpha = 1
  }
  const bands = (cols: string[], wobble: number) => {
    let y = 0
    let i = 0
    while (y < H) {
      const h = 6 + r() * 20
      g.fillStyle = cols[i++ % cols.length]
      g.beginPath()
      g.moveTo(0, y)
      for (let x = 0; x <= W; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * wobble)
      g.lineTo(W, y + h + 2)
      for (let x = W; x >= 0; x -= 16) g.lineTo(x, y + h + Math.sin(x * 0.025 + i * 2) * wobble)
      g.closePath()
      g.fill()
      y += h
    }
  }
  const caps = (col: string, size: number) => {
    g.fillStyle = col
    g.fillRect(0, 0, W, size)
    g.fillRect(0, H - size, W, size)
  }
  switch (key) {
    case 'earth': {
      const sea = g.createLinearGradient(0, 0, 0, H)
      sea.addColorStop(0, '#1d4f8c')
      sea.addColorStop(0.5, '#2a64a8')
      sea.addColorStop(1, '#1d4f8c')
      g.fillStyle = sea
      g.fillRect(0, 0, W, H)
      // continents: clusters of small patches, so the coasts are ragged rather than round
      for (let c = 0; c < 7; c++) {
        const cx = r() * W
        const cy = (0.25 + r() * 0.5) * H
        const spread = 18 + r() * 34
        for (let k = 0; k < 70; k++) {
          const a = r() * Math.PI * 2
          const d = spread * Math.sqrt(r())
          const x = cx + Math.cos(a) * d * 1.4
          const y = cy + Math.sin(a) * d
          g.fillStyle = ['#557f3a', '#6d8d43', '#9c8a5a', '#47713a'][Math.floor(r() * 4)]
          for (const dx of [-W, 0, W]) {
            g.beginPath()
            g.arc(x + dx, y, 3 + r() * 7, 0, Math.PI * 2)
            g.fill()
          }
        }
      }
      caps('#eef3f6', 14)
      // clouds: thin streaks
      g.globalAlpha = 0.5
      g.fillStyle = '#ffffff'
      for (let k = 0; k < 90; k++) {
        const x = r() * W
        const y = (0.08 + r() * 0.84) * H
        g.beginPath()
        g.ellipse(x, y, 10 + r() * 26, 1.5 + r() * 3, (r() - 0.5) * 0.4, 0, Math.PI * 2)
        g.fill()
      }
      g.globalAlpha = 1
      break
    }
    case 'moon':
      fill('#a4a29d')
      blobs(9, ['#7d7c78', '#86847f'], 16, 42, 0.8, [0.2, 0.75])
      craters(160, '#6f6e6a', '#cfcdc8', 12)
      break
    case 'mercury':
      fill('#8e8579')
      blobs(10, ['#7a7166', '#a1978a'], 12, 30, 0.6)
      craters(220, '#5f574e', '#c2b7a8', 10)
      break
    case 'mars':
      fill('#b4542f')
      blobs(22, ['#8a3b22', '#c86a3e', '#7a3520'], 10, 34, 0.7, [0.2, 0.8])
      craters(40, '#7d3a22', '#d58b62', 6)
      caps('#f2ece4', 12)
      break
    case 'venus':
      bands(['#e3c88f', '#d8b976', '#ecd6a6', '#cfae6e'], 10)
      blobs(30, ['#f1e2bb'], 10, 30, 0.35)
      break
    case 'jupiter':
      bands(['#e9dcc0', '#c58f5f', '#ddc39b', '#a8704a', '#efe3cb', '#b98458'], 4)
      g.fillStyle = '#b5482f'
      g.beginPath()
      g.ellipse(W * 0.62, H * 0.64, 26, 13, 0, 0, Math.PI * 2)
      g.fill()
      break
    case 'saturn':
      bands(['#e8d6a4', '#d4b97c', '#efe0b8', '#c9ab6f'], 3)
      break
    case 'uranus':
      bands(['#a6dbe0', '#9dd3da', '#b1e2e6'], 2)
      break
    case 'neptune':
      bands(['#3d63c9', '#4a74d6', '#3356b3', '#5583df'], 3)
      g.fillStyle = '#20357a'
      g.beginPath()
      g.ellipse(W * 0.3, H * 0.6, 20, 10, 0, 0, Math.PI * 2)
      g.fill()
      break
    default:
      fill('#cdb79e')
      blobs(14, ['#a88d72', '#e8dccb', '#8f7663'], 12, 30, 0.7)
      g.fillStyle = '#f1e9dc'
      g.beginPath()
      g.ellipse(W * 0.55, H * 0.55, 40, 30, 0, 0, Math.PI * 2)
      g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
const PAINTED: Record<string, THREE.CanvasTexture> = {}
const texOf = (key: string) => (PAINTED[key] ??= paint(key))

function Globe({ k, x }: { k: string; x: number }) {
  const m = materials()
  const ref = useRef<THREE.Mesh>(null)
  // a photographed map of the world (Solar System Scope, CC BY 4.0) once it has loaded; the painted one until then
  const real = useReal(`planets/${k}.jpg`)
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({ map: real ?? texOf(k), roughness: k === 'earth' ? 0.55 : 0.8, clearcoat: k === 'earth' ? 0.3 : 0 }), [k, real])
  const ringTex = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#d9c48f', roughness: 0.6, transparent: true, opacity: 0.8, side: THREE.DoubleSide }), [])
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.25
  })
  return (
    <group position={[x, GLOBE_Y, 0]}>
      {/* a brass stem from the arm */}
      <mesh position={[0, -(GLOBE_Y - ARM_Y) / 2 - 0.6, 0]} material={m.brass} castShadow>
        <cylinderGeometry args={[0.35, 0.35, GLOBE_Y - ARM_Y - GLOBE_R + 1.2, 12]} />
      </mesh>
      <group rotation-z={0.38}>
        <mesh ref={ref} material={mat} castShadow>
          <sphereGeometry args={[GLOBE_R, 48, 32]} />
        </mesh>
        {k === 'saturn' && (
          <mesh rotation-x={Math.PI / 2} material={ringTex}>
            <ringGeometry args={[GLOBE_R * 1.3, GLOBE_R * 2.1, 64]} />
          </mesh>
        )}
      </group>
    </group>
  )
}

// ---------- the frame every station shares ----------

function Frame({ x, arm }: { x: number; arm: boolean }) {
  const m = materials()
  return (
    <group>
      <mesh position={[x, PLINTH_TOP / 2, 0]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[19, PLINTH_TOP, 15]} />
      </mesh>
      {/* the post, and the arm that holds the experiment and the globe */}
      <mesh position={[x - 7, ARM_Y / 2 + 0.6, -4]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.55, 0.55, ARM_Y, 16]} />
      </mesh>
      <mesh position={[x - 3.25, ARM_Y + 0.6, -4]} rotation-z={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[0.5, 0.5, 8.6, 16]} />
      </mesh>
      <mesh position={[x, ARM_Y + 0.6, -2]} rotation-x={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[0.45, 0.45, 4.6, 16]} />
      </mesh>
      {/* a white measuring board behind the experiment */}
      <mesh position={[x + 0.5, 19.5, -4.4]} castShadow receiveShadow>
        <boxGeometry args={[9, 34, 0.4]} />
        <meshPhysicalMaterial color="#f4f1ea" roughness={0.7} />
      </mesh>
      {Array.from({ length: 17 }, (_, i) => (
        <mesh key={i} position={[x - 3.2 + (i % 5 === 0 ? 0.7 : 0), 3.5 + i * 2, -4.15]}>
          <boxGeometry args={[i % 5 === 0 ? 2.2 : 1.2, 0.12, 0.05]} />
          <meshBasicMaterial color="#565a62" />
        </mesh>
      ))}
      {!arm && null}
    </group>
  )
}

// ---------- a spring with real coils: the tube is rebuilt in place as it stretches ----------

const COILS = 13
const SEG = 13 * 18
const RAD = 6
function useSpring(radius = 1.15, wire = 0.13) {
  const geo = useMemo(() => {
    const gm = new THREE.BufferGeometry()
    gm.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * RAD * 3), 3))
    gm.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((SEG + 1) * RAD * 3), 3))
    const idx: number[] = []
    for (let i = 0; i < SEG; i++)
      for (let j = 0; j < RAD; j++) {
        const a = i * RAD + j
        const b = i * RAD + ((j + 1) % RAD)
        idx.push(a, a + RAD, b, b, a + RAD, b + RAD)
      }
    gm.setIndex(idx)
    return gm
  }, [])
  const set = (len: number) => {
    const pos = geo.attributes.position as THREE.BufferAttribute
    const nor = geo.attributes.normal as THREE.BufferAttribute
    const w = 2 * Math.PI * COILS
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG
      const th = w * u
      const c = [radius * Math.cos(th), -len * u, radius * Math.sin(th)]
      const t = new THREE.Vector3(-radius * w * Math.sin(th), -len, radius * w * Math.cos(th)).normalize()
      const n = new THREE.Vector3(-Math.cos(th), 0, -Math.sin(th))
      const b = new THREE.Vector3().crossVectors(t, n)
      for (let j = 0; j < RAD; j++) {
        const ph = (j / RAD) * Math.PI * 2
        const dx = n.x * Math.cos(ph) + b.x * Math.sin(ph)
        const dy = n.y * Math.cos(ph) + b.y * Math.sin(ph)
        const dz = n.z * Math.cos(ph) + b.z * Math.sin(ph)
        const k = i * RAD + j
        pos.setXYZ(k, c[0] + wire * dx, c[1] + wire * dy, c[2] + wire * dz)
        nor.setXYZ(k, dx, dy, dz)
      }
    }
    pos.needsUpdate = true
    nor.needsUpdate = true
    geo.computeBoundingSphere()
  }
  return { geo, set }
}

/** When the experiment starts (the `run` value turns on, or the lab's numbers change), and the clock since then. */
function useStart(live: CutState, sig: string) {
  const st = useRef<{ t0: number | null; sig: string }>({ t0: null, sig })
  return (t: number) => {
    const s = st.current
    const on = live.liveMode ? true : (live.run ?? 0) > 0.5
    if (!on) {
      s.t0 = null
      return -1
    }
    if (s.t0 === null || s.sig !== sig) {
      s.t0 = t
      s.sig = sig
    }
    return t - s.t0
  }
}

// ---------- the four experiments ----------

function SpringBalance({ x, i, live }: { x: number; i: number; live: CutState }) {
  const m = materials()
  const { geo, set } = useSpring()
  const block = useRef<THREE.Group>(null)
  const g = live[`g${i}`] ?? 9.8
  const S = Math.min(25, 1.0 * g) // cm of stretch: 1 cm per m/s²
  const since = useStart(live, `${g}`)
  const L0 = 5
  useLayoutEffect(() => set(L0), [set])
  useFrame(({ clock }) => {
    const t = since(clock.elapsedTime)
    // a damped bounce as the block is let go, settling at the stretch where the spring holds its weight
    const s = t < 0 ? 0 : S * (1 - Math.exp(-t / 0.55) * Math.cos(t * 2 * Math.PI * 1.1))
    set(L0 + s)
    if (block.current) block.current.position.y = ARM_Y - L0 - s
  })
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, ARM_Y, 0]} geometry={geo} material={m.steel} castShadow />
      <group ref={block} position={[0, ARM_Y - L0, 0]}>
        <mesh position={[0, -0.6, 0]} material={m.steel}>
          <torusGeometry args={[0.5, 0.12, 8, 20]} />
        </mesh>
        <mesh position={[0, -2.9, 0]} material={m.brass} castShadow>
          <cylinderGeometry args={[1.9, 1.9, 3.6, 40]} />
        </mesh>
        {/* the pointer that reads the board */}
        <mesh position={[-2.2, -2.9, -2.2]} rotation-y={-0.7} castShadow>
          <boxGeometry args={[3.2, 0.18, 0.18]} />
          <meshStandardMaterial color="#c8382c" />
        </mesh>
      </group>
    </group>
  )
}

function Drop({ x, i, live }: { x: number; i: number; live: CutState }) {
  const m = materials()
  const ball = useRef<THREE.Mesh>(null)
  const T = (live[`r${i}`] ?? 0.64) * SLOW_FALL // the engine's fall time, slowed
  const top = ARM_Y - 3.2
  const D = top - (PLINTH_TOP + 1.3)
  // all four drop again together, once the slowest has landed
  const cycle = Math.max(...[0, 1, 2, 3].map((j) => (live[`r${j}`] ?? 0.64) * SLOW_FALL)) + 1.8
  const since = useStart(live, `${T}-${cycle}`)
  useFrame(({ clock }) => {
    let t = since(clock.elapsedTime)
    if (t >= 0) t = t % cycle
    const k = t < 0 ? 0 : Math.min(1, (t / T) ** 2)
    if (ball.current) ball.current.position.y = top - D * k
  })
  return (
    <group position={[x, 0, 0]}>
      {/* the release magnet under the arm */}
      <mesh position={[0, ARM_Y - 1.2, 0]} material={m.blackPvc} castShadow>
        <cylinderGeometry args={[1.1, 1.1, 2.2, 24]} />
      </mesh>
      <mesh ref={ball} position={[0, top, 0]} castShadow>
        <sphereGeometry args={[1.3, 32, 24]} />
        <meshPhysicalMaterial color="#e8641c" roughness={0.3} clearcoat={0.8} />
      </mesh>
      <mesh position={[0, PLINTH_TOP + 0.05, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[1.6, 2.1, 32]} />
        <meshBasicMaterial color="#e8dccb" />
      </mesh>
    </group>
  )
}

function Swing({ x, i, live }: { x: number; i: number; live: CutState }) {
  const m = materials()
  const arm = useRef<THREE.Group>(null)
  const T = live[`r${i}`] ?? 2 // the engine's period, in real time
  const L = 28
  const A = 0.42
  const since = useStart(live, `${T}`)
  useFrame(({ clock }) => {
    const t = since(clock.elapsedTime)
    const th = t < 0 ? A : A * Math.cos((2 * Math.PI * t) / T)
    if (arm.current) arm.current.rotation.z = th
  })
  return (
    <group position={[x, ARM_Y, 0]}>
      <mesh material={m.brass} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.5, 0.5, 1.4, 16]} />
      </mesh>
      <group ref={arm}>
        <mesh position={[0, -L / 2, 0]} material={m.nylon}>
          <cylinderGeometry args={[0.06, 0.06, L, 6]} />
        </mesh>
        <mesh position={[0, -L - 1.6, 0]} material={m.brass} castShadow>
          <sphereGeometry args={[1.8, 32, 24]} />
        </mesh>
      </group>
    </group>
  )
}

function Jumper({ x, i, live }: { x: number; i: number; live: CutState }) {
  const fig = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const hM = live[`r${i}`] ?? 0.5
  const H = Math.min(33, hM * 10) // 10 cm a metre, kept on the board
  const T = live[`a${i}`] ?? 0.64 // the engine's time in the air, real time
  const crouch = 0.35
  // all four jump again together, once the last has landed
  const cycle = crouch + Math.max(...[0, 1, 2, 3].map((j) => live[`a${j}`] ?? 0.64)) + 1.2
  const since = useStart(live, `${T}-${cycle}`)
  const skin = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#f2f0ea', roughness: 0.35, clearcoat: 0.6 }), [])
  useFrame(({ clock }) => {
    let t = since(clock.elapsedTime)
    if (t >= 0) t = t % cycle
    let y = 0
    let squash = 1
    if (t >= 0 && t < crouch) squash = 1 - 0.25 * Math.sin((t / crouch) * Math.PI)
    else if (t >= crouch && t < crouch + T) {
      const u = (t - crouch) / T
      y = H * 4 * u * (1 - u)
    } else if (t >= crouch + T) squash = 1 - 0.18 * Math.exp(-(t - crouch - T) * 8) * Math.sin((t - crouch - T) * 30)
    if (fig.current) fig.current.position.y = PLINTH_TOP + y
    if (body.current) body.current.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash))
  })
  return (
    <group position={[x, 0, 1]}>
      <group ref={fig}>
        <group ref={body}>
          <mesh position={[0, 2.4, 0]} material={skin} castShadow>
            <capsuleGeometry args={[1.5, 1.8, 8, 20]} />
          </mesh>
          {[-0.55, 0.55].map((dx) => (
            <mesh key={dx} position={[dx, 3.2, 1.35]}>
              <sphereGeometry args={[0.22, 12, 10]} />
              <meshStandardMaterial color="#1d1d1f" />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  )
}

// ---------- labels: small plaques in the scene (the world's name, and its number once it has been said) ----------

const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2))
function label(exp: number, v: number): string {
  if (exp === 0) return `${fmt(v)} N`
  if (exp === 3) return v < 1 ? `${(v * 100).toFixed(0)} cm` : `${fmt(v)} m`
  return `${fmt(v)} s`
}

/** A rounded card with text, painted into a texture: lines of [text, size px, weight, colour]. */
export function card(lines: [string, number, number, string][], w: number, h: number, bg: string) {
  const k = 2
  const c = document.createElement('canvas')
  c.width = w * k
  c.height = h * k
  const g = c.getContext('2d')!
  g.scale(k, k)
  g.fillStyle = bg
  g.beginPath()
  g.roundRect(1, 1, w - 2, h - 2, Math.min(h / 2, 22))
  g.fill()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const total = lines.reduce((a, l) => a + l[1] * 1.18, 0)
  let y = h / 2 - total / 2
  for (const [text, size, weight, col] of lines) {
    g.font = `${weight} ${size}px Satoshi, Inter, system-ui, sans-serif`
    g.fillStyle = col
    g.fillText(text, w / 2, y + (size * 1.18) / 2)
    y += size * 1.18
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function Label({ x, i, live, k }: { x: number; i: number; live: CutState; k: string }) {
  const v = live[`r${i}`]
  const g = live[`g${i}`]
  const exp = live.exp ?? 0
  const name = useMemo(() => new THREE.MeshBasicMaterial({ map: card([[NAME[k], 30, 500, '#1b1712']], 180, 56, 'rgba(255,255,255,0.92)'), transparent: true, toneMapped: false }), [k])
  const num = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: card(
          [
            [v != null ? label(exp, v) : '', 46, 500, '#1b1712'],
            [g ? `g = ${g.toFixed(2)} m/s²` : '', 22, 400, '#5b5348'],
          ],
          220,
          96,
          'rgba(255,255,255,0.82)',
        ),
        transparent: true,
        toneMapped: false,
        opacity: 0,
        depthWrite: false,
      }),
    [v, g, exp],
  )
  const card2 = useRef<THREE.Mesh>(null)
  useFrame(() => {
    const show = Math.min(1, live.liveMode ? 1 : (live[`n${i}`] ?? 0))
    num.opacity = show
    if (card2.current) card2.current.position.y = -3.9 - (1 - show) * 0.6
  })
  return (
    <group position={[x + 5.2, ARM_Y + 4.2, 0.6]}>
      <mesh material={name}>
        <planeGeometry args={[5.4, 1.68]} />
      </mesh>
      <mesh ref={card2} material={num} position={[0, -3.9, 0]}>
        <planeGeometry args={[6.6, 2.88]} />
      </mesh>
    </group>
  )
}

function Station({ i, live }: { i: number; live: CutState }) {
  const k = WORLD_KEYS[live[`w${i}`] ?? 2] ?? 'earth'
  const x = XS[i]
  const exp = live.exp ?? 0
  return (
    <group>
      <Frame x={x} arm />
      <Globe k={k} x={x} />
      {exp === 0 && <SpringBalance x={x} i={i} live={live} />}
      {exp === 1 && <Drop x={x} i={i} live={live} />}
      {exp === 2 && <Swing x={x} i={i} live={live} />}
      {exp === 3 && <Jumper x={x} i={i} live={live} />}
      <Label x={x} i={i} live={live} k={k} />
    </group>
  )
}

export function WorldsScene({ live }: { live: CutState; tags: string[] }) {
  // keyed by the setup, so a station rebuilds when its world or experiment changes
  const key = [live.exp, live.w0, live.w1, live.w2, live.w3].join('-')
  return (
    <Studio extent={64} sun={[-40, 70, 50]}>
      <group key={key}>
        {[0, 1, 2, 3].map((i) => (
          <Station key={i} i={i} live={live} />
        ))}
      </group>
    </Studio>
  )
}

// ---------- the engine's numbers as scene values ----------

type Params = Record<string, number | string>
export function worldsState(params: Params, results: Record<string, number | null>): CutState {
  const s: CutState = { exp: Math.max(0, EXPS.indexOf(String(params.experiment ?? 'weight') as (typeof EXPS)[number])) }
  ;['w1', 'w2', 'w3', 'w4'].forEach((w, i) => {
    s[`w${i}`] = Math.max(0, WORLD_KEYS.indexOf(String(params[w] ?? 'earth') as (typeof WORLD_KEYS)[number]))
    const g = results[`g${i + 1}`]
    const r = results[`r${i + 1}`]
    const a = results[`a${i + 1}`]
    if (g != null) s[`g${i}`] = g
    if (r != null) s[`r${i}`] = r
    if (a != null) s[`a${i}`] = a
  })
  return s
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]
const VIEW = { cam: C(-14, 40, 138), look: C(-14, 22, 0), fov: 32 }

/** The worlds lab's live scene (no film): the lab looks it up by its engine. */
export const worldsLive: ShortDef = {
  id: 'worlds',
  title: 'Same experiment, different worlds',
  lab: 'engine:worlds',
  tryLabel: 'Open the lab',
  initial: { exp: 0, w0: 2, w1: 3, w2: 4, w3: 5, run: 0 },
  Scene: WorldsScene,
  shots: [],
  live: { view: VIEW, map: (params, results) => worldsState(params, results) },
  toby: { at: C(-50, 0, 10), lookAt: C(0, 20, 0) },
}

/** A film for one question, from the film builder: its lines and numbers are the backend's; the camera is ours. */
export function makeWorldsFilm(f: BuiltFilm): ShortDef {
  const results = Object.fromEntries(f.readouts.map((r) => [r.id, r.value]))
  const initial: CutState = { ...worldsState(f.params, results), run: 0, n0: 0, n1: 0, n2: 0, n3: 0 }
  const lastWorld = f.shots.reduce((last, s, i) => (s.kind === 'world' ? i : last), -1)
  const exp = initial.exp
  // where the eye goes on each station: the hanging block, the whole drop, the swinging bob, the whole jump
  const eye = (w: number): { y: number; d: number } => {
    const g = initial[`g${w}`] ?? 9.8
    if (exp === 0) return { y: ARM_Y - 5 - Math.min(25, g) - 3, d: 28 }
    if (exp === 1) return { y: 19, d: 56 }
    if (exp === 2) return { y: 12, d: 46 }
    const h = Math.min(33, (initial[`r${w}`] ?? 0.5) * 10)
    return { y: Math.max(8, h / 2 + 4), d: Math.max(34, h * 1.6 + 20) }
  }
  const shots: Shot[] = f.shots.map((s, i) => {
    const x = s.world != null ? XS[s.world] : 0
    const after = i > lastWorld && lastWorld >= 0 ? { n0: 1, n1: 1, n2: 1, n3: 1 } : undefined
    const base = { say: s.say, toby: s.toby, set: { ...(after ?? {}), ...(s.kind === 'world' ? { [`n${s.world}`]: 1 } : {}) } }
    switch (s.kind) {
      case 'run':
        return { ...base, cam: [C(-4, 26, 104), C(2, 24, 96)], look: C(8, 20, 0), fov: 32, focus: 70, cue: { at: 0.15, set: { run: 1 } } }
      case 'world': {
        const { y, d } = eye(s.world!)
        return { ...base, cam: [C(x + d * 0.22, y + d * 0.14, d * 1.08), C(x + d * 0.16, y + d * 0.1, d)], look: C(x, y, 0), fov: 30, focus: d * 0.35, set: { ...base.set, run: 1 } }
      }
      case 'globe':
        return { ...base, cam: [C(x + 4, GLOBE_Y + 2, 22), C(x + 2, GLOBE_Y + 1, 17)], look: C(x, GLOBE_Y, 0), fov: 28, focus: 8 }
      case 'globes':
        return { ...base, cam: [C(-34, GLOBE_Y + 3, 46), C(34, GLOBE_Y + 3, 46)], look: [C(-30, GLOBE_Y - 2, 0), C(30, GLOBE_Y - 2, 0)], fov: 30, focus: 30 }
      default:
        // the row sits a little left of centre, clear of Dr. Toby in the corner
        return { ...base, cam: [C(12, 34, 118), C(10, 32, 108)], look: C(8, 24, 0), fov: 32, focus: 80 }
    }
  })
  const q = new URLSearchParams(Object.entries(f.params).map(([k, v]) => [k, String(v)]))
  return { ...worldsLive, title: f.title, lab: `engine:worlds?${q}`, initial, shots }
}
