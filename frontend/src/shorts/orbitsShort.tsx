// Short: why satellites don't fall down (Newton's cannon). A desk globe with a little mountain and a
// brass cannon on top. Cannonballs are traced with real inverse-square gravity (velocity Verlet):
// slow ones curve down and land, faster ones land further away, and at circular speed the ground curves
// away as fast as the ball falls, so it falls around the Earth forever. Faster still gives an ellipse.
// For the real Earth, low orbit needs about 7.9 km/s and takes about 90 minutes. The globe is a model,
// sped up: one low orbit here takes 7 seconds. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { materials, type CutState } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const CEN = new THREE.Vector3(0, 31, 0)
const RE = 11
const R0 = RE + 1.5 // the cannon's muzzle, on top of the mountain
const T_CIRC = 7
const VC = (2 * Math.PI * R0) / T_CIRC
const GM = VC * VC * R0
const SPEEDS = [0.45, 0.7, 0.86, 1.0, 1.16]

interface Path {
  pts: THREE.Vector3[]
  times: number[]
  crash: boolean
}

function flight(f: number): Path {
  let p = new THREE.Vector2(0, R0)
  let v = new THREE.Vector2(VC * f, 0)
  const acc = (q: THREE.Vector2) => q.clone().multiplyScalar(-GM / Math.pow(q.length(), 3))
  const pts: THREE.Vector3[] = []
  const times: number[] = []
  const dt = 0.004
  let a = acc(p)
  let swept = 0
  let prev = Math.atan2(p.x, p.y)
  for (let t = 0, i = 0; i < 20000; i++, t += dt) {
    if (i % 5 === 0) {
      pts.push(new THREE.Vector3(CEN.x + p.x, CEN.y + p.y, CEN.z + 1.2))
      times.push(t)
    }
    p = p.clone().add(v.clone().multiplyScalar(dt)).add(a.clone().multiplyScalar(0.5 * dt * dt))
    const a2 = acc(p)
    v = v.clone().add(a.clone().add(a2).multiplyScalar(0.5 * dt))
    a = a2
    const ang = Math.atan2(p.x, p.y)
    let d = ang - prev
    if (d < -Math.PI) d += 2 * Math.PI
    if (d > Math.PI) d -= 2 * Math.PI
    swept += d
    prev = ang
    if (p.length() < RE + 0.15) return { pts, times, crash: true }
    if (swept > Math.PI * 2) break
  }
  return { pts, times, crash: false }
}

function earthTexture() {
  const w = 1024
  const h = 512
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const img = g.createImageData(w, h)
  // value noise for continents
  const N = 64
  let s = 7
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  const grid = Array.from({ length: N * N }, r)
  const at = (x: number, y: number) => grid[((y % N) + N) % N * N + (((x % N) + N) % N)]
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const fx = x - xi
    const fy = y - yi
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx
    return a + (b - a) * sy
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x / w) * 8
      const v = (y / h) * 4
      let n = 0
      let amp = 0.55
      let f = 1
      for (let o = 0; o < 4; o++) {
        n += noise(u * f, v * f) * amp
        amp *= 0.5
        f *= 2
      }
      const lat = Math.abs(y / h - 0.5) * 2
      const i = (y * w + x) * 4
      let col: [number, number, number]
      if (lat > 0.86) col = [236, 240, 244]
      else if (n > 0.56) col = n > 0.66 ? [156, 132, 92] : [96, 132, 70]
      else col = [36 + n * 40, 92 + n * 60, 150 + n * 50]
      img.data[i] = col[0]
      img.data[i + 1] = col[1]
      img.data[i + 2] = col[2]
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function Globe() {
  const m = materials()
  const map = useMemo(earthTexture, [])
  const g = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (g.current) g.current.rotation.y += dt * 0.03
  })
  return (
    <group>
      <mesh position={[0, 0.7, -4.5]} material={m.oakBlock} castShadow receiveShadow>
        <cylinderGeometry args={[7, 8, 1.4, 64]} />
      </mesh>
      {/* the stand rises behind the plane of the flights, so the balls never pass through it */}
      <mesh position={[0, (1.4 + CEN.y - 4) / 2, -4.5]} material={m.brass} castShadow>
        <cylinderGeometry args={[0.6, 0.9, CEN.y - 4 - 1.4, 24]} />
      </mesh>
      <group ref={g} position={CEN} rotation-z={0.0}>
        <mesh castShadow receiveShadow>
          <sphereGeometry args={[RE, 96, 64]} />
          <meshPhysicalMaterial map={map} roughness={0.5} clearcoat={0.6} clearcoatRoughness={0.25} />
        </mesh>
      </group>
      {/* a mountain and a cannon on top */}
      <mesh position={[0, CEN.y + RE + 0.15, 0]} scale={[1, 0.75, 0.8]} castShadow>
        <dodecahedronGeometry args={[1.25, 1]} />
        <meshStandardMaterial color="#6f6453" roughness={0.95} flatShading />
      </mesh>
      <group position={[0, CEN.y + R0 - 0.1, 0]}>
        <mesh rotation-z={-Math.PI / 2} position={[0.35, 0, 0]} material={m.brass} castShadow>
          <cylinderGeometry args={[0.16, 0.24, 1.2, 16]} />
        </mesh>
        <mesh position={[-0.1, -0.15, 0]} material={m.ebony}>
          <boxGeometry args={[0.8, 0.3, 0.5]} />
        </mesh>
      </group>
    </group>
  )
}

function Flight({ path, live, k }: { path: Path; live: CutState; k: number }) {
  const key = `v${k}`
  const geo = useMemo(() => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path.pts), Math.min(1200, path.pts.length), 0.17, 8, false), [path])
  const mat = useMemo(() => glowMat(k === 3 ? '#9fe2ff' : k === 4 ? '#c6a2ff' : '#ffcf7a', 2.6, 1), [k])
  const ball = useRef<THREE.Mesh>(null)
  const t0 = useRef<number | null>(null)
  const total = path.times[path.times.length - 1]
  useFrame(({ clock }) => {
    const on = (live[key] ?? 0) > 0.5
    if (on && t0.current === null) t0.current = clock.elapsedTime
    if (!on) t0.current = null
    const fade = live.dimOld ?? 0
    mat.opacity = on ? (k >= 3 ? 0.95 : 0.9 - fade * 0.6) : 0
    let t = t0.current === null ? 0 : clock.elapsedTime - t0.current
    if (!path.crash) t = t % total // an orbit goes round and round
    const frac = Math.min(1, t / total)
    const idx = geo.index!.count
    geo.setDrawRange(0, on ? Math.floor(idx * (path.crash ? frac : t0.current !== null && clock.elapsedTime - t0.current > total ? 1 : frac)) : 0)
    if (ball.current) {
      ball.current.visible = on
      let i = 0
      while (i < path.times.length - 1 && path.times[i] < Math.min(t, total)) i++
      ball.current.position.copy(path.pts[i])
    }
  })
  return (
    <>
      <mesh geometry={geo} material={mat} />
      <mesh ref={ball} material={materials().ebony}>
        <sphereGeometry args={[0.3, 16, 12]} />
      </mesh>
    </>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  cannon: { at: [0, CEN.y + R0 + 1.4, 0.5], text: 'A cannon on a mountain' },
  orbit: { at: [R0 + 2.5, CEN.y + 4, 0.5], text: 'Falling all the way round' },
  ellipse: { at: [0, CEN.y - 26, 0.5], text: 'Faster: an oval orbit' },
}

function LiveOrbit({ live }: { live: CutState }) {
  const f = Math.round((live.f ?? 1) * 100) / 100
  const path = useMemo(() => flight(f), [f])
  const run = useMemo<CutState>(() => ({ v3: 1 }), [])
  return (
    <Studio extent={44} sun={[-34, 60, 44]}>
      <Globe />
      <Flight key={f} path={path} live={run} k={3} />
    </Studio>
  )
}

function Scene({ live }: { live: CutState }) {
  if (live.liveMode) return <LiveOrbit live={live} />
  return <StoryScene live={live} />
}

function StoryScene({ live }: { live: CutState }) {
  const paths = useMemo(() => SPEEDS.map(flight), [])
  return (
    <Studio extent={44} sun={[-34, 60, 44]}>
      <Globe />
      {paths.map((p, k) => (
        <Flight key={k} path={p} live={live} k={k} />
      ))}
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]
const TOPY = CEN.y + R0

export const orbitsShort: ShortDef = {
  id: 'orbit',
  title: "Why satellites don't fall down",
  lab: 'engine:orbits',
  tryLabel: 'Launch your own orbit',
  initial: { v0: 0, v1: 0, v2: 0, v3: 0, v4: 0, dimOld: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [6, 38, 96], look: [0, 30, 0], fov: 30 },
    // the launch speed as a fraction of circular-orbit speed (the engine's own slider)
    map: (p) => ({ f: Number(p.speed_fraction ?? 1) }),
  },
  toby: { h: 28, at: [21, 0, 10], lookAt: [0, 31, 0] },
  shots: [
    { say: "Why don't satellites fall down?", cam: [C(6, 38, 92), C(3, 35, 82)], look: C(0, 30, 0), fov: 30, focus: 60, toby: true },
    { say: 'Put a cannon on a very tall mountain, and fire.', cam: [C(5, TOPY + 3, 14), C(4, TOPY + 2.4, 11)], look: C(1, TOPY, 0), fov: 28, focus: 5, cue: { at: 0.55, set: { v0: 1 } }, tags: ['cannon'] },
    { say: 'The ball curves down and hits the ground.', cam: [C(12, 44, 46), C(10, 42, 42)], look: C(6, 38, 0), fov: 30, focus: 30 },
    { say: 'Fire faster, and it lands further away.', cam: [C(14, 38, 64), C(12, 36, 58)], look: C(5, 33, 0), fov: 30, focus: 40, cue: { at: 0.2, set: { v1: 1 } } },
    { say: 'Faster still.', cam: [C(10, 34, 72), C(8, 33, 66)], look: C(3, 29, 0), fov: 30, focus: 50, cue: { at: 0.1, set: { v2: 1 } } },
    { say: 'But the Earth is round. The ground keeps curving away beneath it.', cam: [C(20, 32, 46), C(18, 31, 42)], look: C(8, 26, 0), fov: 30, focus: 30 },
    { say: 'Fast enough, and the ground falls away exactly as fast as the ball falls.', cam: [C(4, 36, 86), C(2, 34, 80)], look: C(0, 31, 0), fov: 30, focus: 60, set: { dimOld: 1 }, cue: { at: 0.25, set: { v3: 1 } } },
    { say: 'It falls all the way around, forever. That is an orbit.', cam: [C(-14, 38, 78), C(-10, 36, 72)], look: C(0, 31, 0), fov: 30, focus: 60, tags: ['orbit'] },
    { say: 'A satellite is falling the whole time. It just keeps missing the ground.', cam: [C(-3, CEN.y + R0 + 4, 18), C(-2, CEN.y + R0 + 3, 15)], look: C(0, CEN.y + R0 - 1, 0), fov: 28, focus: 8 },
    { say: 'Real satellites do exactly this, just far higher and far faster than any cannonball.', cam: [C(10, 42, 80), C(6, 38, 74)], look: C(0, 31, 0), fov: 30, focus: 60 },
    { say: 'Any faster, and the orbit stretches into an oval.', cam: [C(6, 32, 110), C(4, 30, 100)], look: C(0, 24, 0), fov: 30, focus: 80, cue: { at: 0.2, set: { v4: 1 } }, tags: ['ellipse'] },
    { say: 'Launch your own orbits in the lab.', cam: [C(3, 35, 82), C(6, 38, 92)], look: C(0, 30, 0), fov: 30, focus: 60, toby: true },
  ],
}
