// The homepage's Igloo-style atmosphere (after igloo.inc): a cold grey world of snow dunes and mist,
// ice shards standing behind each lab, drifting snow, and a whiteout with a colour split while the
// camera travels between labs. Decoration only: nothing here reads or writes physics.

import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'

/** How far the camera is through a trip between two labs: 0 at a lab, 1 halfway. Written by the camera. */
export const transition = { current: 0 }

export const MIST = '#a0a5b1' // Igloo's page grey
export const MIST_HIGH = '#c9ced8'
export const SNOW = '#c4c9d3'

// --- small deterministic noise, so the dunes are the same on every visit
function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
function vnoise(x: number, y: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy)
  const b = hash(ix + 1, iy)
  const c = hash(ix, iy + 1)
  const d = hash(ix + 1, iy + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
function fbm(x: number, y: number) {
  let f = 0
  let amp = 0.5
  for (let o = 0; o < 5; o++) {
    f += amp * vnoise(x, y)
    x *= 2.03
    y *= 2.03
    amp *= 0.5
  }
  return f
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

/** Rolling snow dunes, flat where each lab stands and along the camera's path, mountains behind. */
export function SnowTerrain({ count, gap }: { count: number; gap: number }) {
  const geo = useMemo(() => {
    const width = count * gap + 140
    const depth = 140
    const g = new THREE.PlaneGeometry(width, depth, 260, 140)
    g.rotateX(-Math.PI / 2)
    const cx = ((count - 1) * gap) / 2
    g.translate(cx, 0, -20)
    const p = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i)
      const nearest = Math.min(Math.max(Math.round(x / gap), 0), count - 1) * gap
      const dStation = Math.hypot(x - nearest, z)
      const flatStation = smooth(4.5, 12, dStation)
      const flatPath = smooth(5, 15, Math.abs(z - 4))
      let h = fbm(x * 0.06, z * 0.06) * 3.2 + fbm(x * 0.25, z * 0.25) * 0.35
      if (z < -12) h += smooth(-12, -60, z) * fbm(x * 0.02 + 7, z * 0.02) * 26 // distant ridges
      h *= Math.max(flatStation * flatPath, z < -12 ? smooth(-12, -30, z) : 0)
      p.setY(i, h - 0.03)
    }
    g.computeVertexNormals()
    return g
  }, [count, gap])
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial color={SNOW} roughness={0.96} metalness={0} />
    </mesh>
  )
}

/** A cluster of ice shards behind a lab, like the crystals that hold Igloo's objects. */
export function IceShards({ anchor, size, seed, glass }: { anchor: THREE.Vector3; size: number; seed: number; glass: boolean }) {
  const shards = useMemo(() => {
    const r = rng(seed * 9973 + 17)
    const out: { pos: [number, number, number]; rot: [number, number, number]; scale: [number, number, number] }[] = []
    const n = 7
    for (let i = 0; i < n; i++) {
      const side = i % 2 === 0 ? -1 : 1
      const spread = size * (0.9 + r() * 1.1)
      const h = size * (0.35 + r() * 0.75)
      out.push({
        pos: [anchor.x + side * spread * (0.4 + r() * 0.8), h * 0.42, anchor.z - size * (0.9 + r() * 1.3)],
        rot: [(r() - 0.5) * 0.5, r() * Math.PI, (r() - 0.5) * 0.6],
        scale: [h * 0.22, h, h * 0.22],
      })
    }
    return out
  }, [anchor, size, seed])
  const mat = useMemo(
    () =>
      glass
        ? new THREE.MeshPhysicalMaterial({
            color: '#e6eef8',
            roughness: 0.12,
            transmission: 1,
            thickness: 1.4,
            ior: 1.31, // ice
            attenuationColor: new THREE.Color('#8fb4dc'),
            attenuationDistance: 2.4,
            clearcoat: 1,
            clearcoatRoughness: 0.2,
            envMapIntensity: 1.3,
          })
        : new THREE.MeshStandardMaterial({ color: '#d5e1ee', roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.85 }),
    [glass],
  )
  const geo = useMemo(() => new THREE.OctahedronGeometry(1, 0), [])
  return (
    <group>
      {shards.map((s, i) => (
        <mesh key={i} geometry={geo} material={mat} position={s.pos} rotation={s.rot} scale={s.scale} castShadow />
      ))}
    </group>
  )
}

/** Snow drifting through the whole view; it follows the camera so it is always around you. */
export function Snowfall({ count = 2200 }: { count?: number }) {
  const camera = useThree((s) => s.camera)
  const { geo, mat } = useMemo(() => {
    const r = rng(4242)
    const pos = new Float32Array(count * 3)
    const seed = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (r() - 0.5) * 40
      pos[i * 3 + 1] = r() * 14
      pos[i * 3 + 2] = (r() - 0.5) * 40
      seed[i] = r()
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uPixel: { value: 1 }, uRush: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec3 uCam; uniform float uPixel; uniform float uRush;
        attribute float aSeed; varying float vA;
        void main() {
          vec3 p = position;
          p.y = mod(p.y - uTime * (0.35 + aSeed * 0.45), 14.0);
          p.x += sin(uTime * 0.4 + aSeed * 30.0) * 0.6;
          p.z += cos(uTime * 0.3 + aSeed * 20.0) * 0.4;
          // wrap the box around the camera
          p.x = uCam.x + mod(p.x - uCam.x + 20.0, 40.0) - 20.0;
          p.z = uCam.z + mod(p.z - uCam.z + 20.0, 40.0) - 20.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          vA = smoothstep(0.4, 2.0, d) * (1.0 - smoothstep(14.0, 26.0, d)) * (0.55 + 0.45 * aSeed);
          gl_PointSize = uPixel * (1.2 + aSeed * 2.4 + uRush * 3.0) * (18.0 / max(d, 0.1));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vA;
          gl_FragColor = vec4(vec3(1.0), a);
        }`,
    })
    return { geo: g, mat: m }
  }, [count])
  const dpr = useThree((s) => s.viewport.dpr)
  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime
    mat.uniforms.uCam.value.copy(camera.position)
    mat.uniforms.uPixel.value = dpr
    mat.uniforms.uRush.value = transition.current
  })
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />
}

/** Between labs the mist closes in to a whiteout and the image splits into colour, then clears. */
export function Whiteout({ near, far, aberration }: { near: number; far: number; aberration: { current: { offset: THREE.Vector2 } | null } }) {
  const scene = useThree((s) => s.scene)
  const eased = useRef(0)
  useFrame((_, dt) => {
    eased.current += (transition.current - eased.current) * (1 - Math.exp(-dt * 6))
    const t = eased.current
    const fog = scene.fog as THREE.Fog | null
    if (fog) {
      fog.near = near * (1 - 0.92 * t)
      fog.far = far * (1 - 0.8 * t)
    }
    const ca = aberration.current
    if (ca) ca.offset.set(0.0004 + t * 0.006, 0.0002 + t * 0.003)
  })
  return null
}
