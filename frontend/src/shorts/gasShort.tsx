// Short: why a balloon shrinks in the freezer. A glass cylinder of gas under a free steel piston loaded
// with brass weights (so the pressure stays the same), on a hot plate. Each molecule that hits the
// piston gives it a tiny push. Heat the gas from 300 K to 450 K: molecules speed up (speed ∝ √T),
// hit harder and more often, and the piston rises until the pushes balance the weight again. At
// constant pressure V ∝ T (Charles's law), so 1.5 × the kelvin temperature gives 1.5 × the volume.
// Air molecules at room temperature move at roughly 500 m/s. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { CutPart, materials, ring, type CutState } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const R_IN = 5
const BASE = 4.2 // floor of the gas
const H_COLD = 10 // gas height at 300 K
const N = 170 // molecules drawn in the explainer (the live lab draws the engine's count)
const T_COLD = 300
const T_HOT = 450
const tempOf = (k: number) => T_COLD + (T_HOT - T_COLD) * k
const heightOf = (k: number) => (H_COLD * tempOf(k)) / T_COLD

function HotPlate({ live }: { live: CutState }) {
  const m = materials()
  const coil = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2524', roughness: 0.5, emissive: new THREE.Color('#ff4a1a'), emissiveIntensity: 0 }), [])
  const geo = useMemo(() => {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 400; i++) {
      const a = (i / 400) * Math.PI * 2 * 5
      const r = 1 + (i / 400) * 4.2
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r))
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 600, 0.18, 8, false)
  }, [])
  useFrame(() => {
    coil.emissiveIntensity = (live.heat ?? 0) * 4
  })
  return (
    <group>
      <mesh position={[0, 1.4, 0]} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[16, 2.8, 16]} />
      </mesh>
      <mesh position={[0, 2.9, 0]} receiveShadow>
        <cylinderGeometry args={[6.4, 6.4, 0.2, 48]} />
        <meshStandardMaterial color="#1a1919" roughness={0.3} />
      </mesh>
      <mesh geometry={geo} material={coil} position={[0, 3.05, 0]} />
      <mesh position={[5.6, 2.2, 8.02]} rotation-x={Math.PI / 2} material={m.steel}>
        <cylinderGeometry args={[0.9, 0.9, 0.5, 24]} />
      </mesh>
    </group>
  )
}

function Cylinder({ live }: { live: CutState }) {
  const m = materials()
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#eef8f6', roughness: 0.03, transparent: true, opacity: 0.34, clearcoat: 1, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false }), [])
  const c = { live, cut: 'cutGlass', slide: 9 }
  return (
    <group position={[0, 0, 0]} rotation-y={Math.PI / 2}>
      <CutPart poly={ring(0, R_IN + 0.6, 3.0, BASE)} mat={m.steel} {...c} />
      <CutPart poly={ring(R_IN, R_IN + 0.3, BASE, BASE + 19)} mat={glass} {...c} cast={false} round={0.05} />
      <CutPart poly={ring(R_IN + 0.3, R_IN + 0.8, BASE + 18.4, BASE + 19.2)} mat={m.brass} {...c} />
    </group>
  )
}

function Piston({ live, y }: { live: CutState; y: MutableRefObject<number> }) {
  const m = materials()
  const g = useRef<THREE.Group>(null)
  useFrame(() => {
    if (g.current) g.current.position.y = y.current
  })
  return (
    <group ref={g}>
      <mesh position={[0, 0.7, 0]} material={m.steel} castShadow receiveShadow>
        <cylinderGeometry args={[R_IN - 0.04, R_IN - 0.04, 1.4, 64]} />
      </mesh>
      {[0.35, 1.05].map((h) => (
        <mesh key={h} position={[0, h, 0]} material={m.rubber}>
          <torusGeometry args={[R_IN - 0.05, 0.08, 8, 64]} />
        </mesh>
      ))}
      <mesh position={[0, 3.2, 0]} material={m.steel} castShadow>
        <cylinderGeometry args={[0.5, 0.5, 3.6, 20]} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <group key={i} position={[0, 5.2 + i * 1.5, 0]}>
          <mesh material={m.brass} castShadow receiveShadow>
            <cylinderGeometry args={[3.2 - i * 0.4, 3.2 - i * 0.4, 1.35, 48]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 9.9, 0]} material={m.brass} castShadow>
        <sphereGeometry args={[0.9, 24, 16]} />
      </mesh>
      {void live}
    </group>
  )
}

function Gas({ live, top }: { live: CutState; top: MutableRefObject<number> }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const sparks = useRef<THREE.InstancedMesh>(null)
  const state = useMemo(() => {
    let s = 91
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    return Array.from({ length: N }, () => {
      const a = r() * Math.PI * 2
      const rad = Math.sqrt(r()) * (R_IN - 0.4)
      const d = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
      return { p: new THREE.Vector3(Math.cos(a) * rad, BASE + 0.3 + r() * (H_COLD - 0.6), Math.sin(a) * rad), d, sp: 0.6 + r() * 0.8 }
    })
  }, [])
  const hits = useMemo(() => Array.from({ length: 24 }, () => ({ p: new THREE.Vector3(), age: 9 })), [])
  const nextHit = useRef(0)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#8fd6ff').multiplyScalar(2.4), toneMapped: false, transparent: true }), [])
  const sparkMat = useMemo(() => glowMat('#ffffff', 3, 1), [])
  const cool = useMemo(() => new THREE.Color('#8fd6ff').multiplyScalar(2.4), [])
  const hot = useMemo(() => new THREE.Color('#ffae6a').multiplyScalar(2.6), [])
  const tmp = useMemo(() => new THREE.Object3D(), [])
  useFrame((_, dt0) => {
    const dt = Math.min(dt0, 1 / 30)
    const lv = !!live.liveMode
    const k = lv ? THREE.MathUtils.clamp(((live.Tr ?? 1) - 0.2) / 4.8, 0, 1) : (live.heat ?? 0)
    const show = lv ? 1 : (live.molecules ?? 0)
    // a slowed-down picture of ~500 m/s; in the live lab, speed grows with √T (the engine's temperature)
    const speed = lv ? 22 * Math.sqrt(live.Tr ?? 1) : 22 * Math.sqrt(tempOf(k) / T_COLD)
    mat.color.copy(cool).lerp(hot, k)
    mat.opacity = show
    const ceil = top.current - 0.25
    state.forEach((m) => {
      m.p.addScaledVector(m.d, speed * m.sp * dt)
      const r = Math.hypot(m.p.x, m.p.z)
      if (r > R_IN - 0.25) {
        const nx = m.p.x / r
        const nz = m.p.z / r
        const dot = m.d.x * nx + m.d.z * nz
        if (dot > 0) {
          m.d.x -= 2 * dot * nx
          m.d.z -= 2 * dot * nz
        }
        m.p.x = nx * (R_IN - 0.25)
        m.p.z = nz * (R_IN - 0.25)
      }
      if (m.p.y < BASE + 0.25 && m.d.y < 0) m.d.y = -m.d.y
      if (m.p.y > ceil) {
        if (m.d.y > 0) {
          m.d.y = -m.d.y
          const h = hits[nextHit.current]
          nextHit.current = (nextHit.current + 1) % hits.length
          h.p.set(m.p.x, ceil + 0.2, m.p.z)
          h.age = 0
        }
        m.p.y = ceil
      }
    })
    const mesh = ref.current
    if (mesh) {
      mesh.visible = show > 0.02
      const count = lv ? Math.min(N, Math.max(1, Math.round(live.N ?? N))) : N
      const size = lv ? Math.max(0.4, (live.rad ?? 0.02) / 0.02) : 1
      state.forEach((m, i) => {
        tmp.position.copy(m.p)
        tmp.rotation.set(0, 0, 0)
        tmp.scale.setScalar(i < count ? size : 0)
        tmp.updateMatrix()
        mesh.setMatrixAt(i, tmp.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    }
    const sp = sparks.current
    if (sp) {
      const on = lv ? 1 : (live.sparks ?? 0)
      sp.visible = on > 0.02
      sparkMat.opacity = on
      hits.forEach((h, i) => {
        h.age += dt
        tmp.position.copy(h.p)
        tmp.rotation.set(Math.PI / 2, 0, 0)
        tmp.scale.setScalar(h.age < 0.3 ? 0.08 + h.age * 1.1 : 0)
        tmp.updateMatrix()
        sp.setMatrixAt(i, tmp.matrix)
      })
      sp.instanceMatrix.needsUpdate = true
    }
  })
  return (
    <>
      <instancedMesh ref={ref} args={[undefined, undefined, N]} material={mat} frustumCulled={false}>
        <sphereGeometry args={[0.12, 10, 8]} />
      </instancedMesh>
      <instancedMesh ref={sparks} args={[undefined, undefined, hits.length]} material={sparkMat} frustumCulled={false}>
        <torusGeometry args={[1, 0.08, 6, 24]} />
      </instancedMesh>
    </>
  )
}

function Scene({ live }: { live: CutState }) {
  const top = useRef(BASE + H_COLD)
  useFrame(() => {
    // the live lab is the engine's fixed box: the piston stays put, and the hits show the pressure
    top.current = BASE + (live.liveMode ? H_COLD : heightOf(live.heat ?? 0))
  })
  return (
    <Studio extent={26}>
      <HotPlate live={live} />
      <Cylinder live={live} />
      <Piston live={live} y={top} />
      <Gas live={live} top={top} />
    </Studio>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  molecules: { at: [3.5, BASE + 2, 3.5], text: 'Air molecules' },
  piston: { at: [0, BASE + H_COLD + 12.4, 0], text: 'Weights keep the pressure the same' },
  cold: { at: [6.8, BASE + H_COLD, 0.5], text: 'Cool' },
  hot: { at: [6.8, BASE + heightOf(1), 0.5], text: 'Hot' },
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]
const TOP = BASE + H_COLD

export const gasShort: ShortDef = {
  id: 'gas',
  title: 'Why a balloon shrinks in the freezer',
  lab: 'engine:gas',
  tryLabel: 'Heat the gas yourself',
  initial: { cutGlass: 0, molecules: 0, sparks: 0, heat: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [10, 30, 56], look: [0, 12, 0], fov: 30 },
    map: (p) => ({ Tr: Number(p.temperature ?? 1), N: Math.round(Number(p.particles ?? 40)) * 3, rad: Number(p.radius ?? 0.02), cutGlass: 1, molecules: 1, sparks: 1 }),
  },
  toby: { h: 20, at: [-17, 0, 6], lookAt: [0, 10, 0] },
  shots: [
    { say: 'Why does a balloon shrink in the freezer?', cam: [C(10, 30, 56), C(7, 26, 48)], look: C(0, 12, 0), fov: 30, focus: 40, toby: true },
    { say: "You'd think air is just empty space.", cam: [C(-6, 16, 30), C(-4, 15, 26)], look: C(0, 11, 0), fov: 30, focus: 20, toby: true },
    { say: 'But look closer. It is packed with molecules, far too small to see.', cam: [C(4, 12, 24), C(3, 11, 20)], look: C(0, 9.5, 0), fov: 28, focus: 8, cue: { at: 0.2, set: { cutGlass: 1, molecules: 1 } }, tags: ['molecules'] },
    { say: 'They fly about incredibly fast, bouncing off everything.', cam: [C(2, 10, 16), C(1.5, 9.6, 13.5)], look: C(0, 8.8, 0), fov: 26, focus: 4 },
    { say: 'Every time one hits the piston, it gives a tiny push.', cam: [C(4, TOP - 3.4, 15), C(3.2, TOP - 2.8, 12.5)], look: C(0, TOP - 0.6, 0), fov: 26, focus: 4, cue: { at: 0.15, set: { sparks: 1 } } },
    { say: 'Together, those pushes hold up the weights.', cam: [C(-8, 24, 30), C(-6, 22, 26)], look: C(0, 15, 0), fov: 30, focus: 20, tags: ['piston'] },
    { say: 'Now heat the gas.', cam: [C(6, 6, 18), C(5, 5, 15)], look: C(0, 3.2, 0), fov: 28, focus: 6, cue: { at: 0.35, set: { heat: 1 } } },
    { say: 'The molecules speed up, and hit harder and more often.', cam: [C(2.4, 12, 16), C(1.8, 11.5, 13.5)], look: C(0, 10.5, 0), fov: 26, focus: 4 },
    { say: 'So the piston rises, until the pushes balance the weights again.', cam: [C(10, 22, 34), C(8, 21, 30)], look: C(0, 16, 0), fov: 30, focus: 20, tags: ['cold', 'hot'] },
    { say: 'The hotter the gas, the more room it takes up.', cam: [C(12, 18, 30), C(10, 17, 27)], look: C(0, 14, 0), fov: 30, focus: 20, tags: ['cold', 'hot'] },
    { say: 'Cool it down, and the opposite happens.', cam: [C(-10, 20, 30), C(-8, 19, 27)], look: C(0, 14, 0), fov: 30, focus: 20, cue: { at: 0.2, set: { heat: 0 } } },
    { say: 'The molecules slow down, and the balloon shrinks.', cam: [C(3, 11, 19), C(2.4, 10.4, 16)], look: C(0, 9.5, 0), fov: 28, focus: 6 },
    { say: 'Now heat the gas yourself in the lab.', cam: [C(7, 26, 48), C(10, 30, 56)], look: C(0, 12, 0), fov: 30, focus: 40, set: { sparks: 0 }, toby: true },
  ],
}
