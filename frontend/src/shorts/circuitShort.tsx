// Short #1: how a bulb lights. A D cell, a knife switch and a torch bulb on an oak desk, in warm window
// light. Everything that matters can be cut in half: the wire (copper and drifting electrons), the
// battery (zinc, manganese dioxide) and the bulb (the tungsten coil).
//
// Units are centimetres. Physics in the script: electrons drift well under a millimetre a second in a
// wire, while the push (the electric field) reaches the bulb almost at once; an alkaline cell gives
// 1.5 V; a lit tungsten filament runs at roughly 2,500 °C and hotter.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { basis, CutPart, materials, ring, type CutState, type P } from './cutaway'
import { Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

// ---------- layout ----------
const BAT = new THREE.Vector3(-8.05, 1.75, -1) // negative end; the cell lies along +x
const SW = new THREE.Vector3(1.5, 0, 6.5)
const BULB = new THREE.Vector3(4.5, 0, -5.5)
const WIRE_CUT = new THREE.Vector3(5.6, 0.14, 8.2) // a 3 cm straight run that can be cut open
const WIRE_LEN = 3
const FILAMENT_Y = 3.34
const R_WIRE = 0.13

// local -x faces the camera (+z); local y runs along +x (lying parts) or up (standing parts)
const LYING = basis([0, 0, -1], [1, 0, 0])
const STANDING = basis([0, 0, -1], [0, 1, 0])

// ---------- small helpers ----------
function Wire({ pts, mat }: { pts: V3[]; mat: THREE.Material }) {
  const geo = useMemo(() => {
    const c = new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(...p)),
      false,
      'centripetal',
    )
    return new THREE.TubeGeometry(c, 220, R_WIRE, 14, false)
  }, [pts])
  return <mesh geometry={geo} material={mat} castShadow receiveShadow />
}

function Lug({ at }: { at: V3 }) {
  const m = materials()
  return (
    <mesh position={at} rotation-x={Math.PI / 2} material={m.brass} castShadow>
      <torusGeometry args={[0.2, 0.06, 10, 24]} />
    </mesh>
  )
}

function Post({ at }: { at: V3 }) {
  const m = materials()
  return (
    <group position={at}>
      <mesh material={m.brass} position-y={0.02} castShadow>
        <cylinderGeometry args={[0.36, 0.36, 0.04, 28]} />
      </mesh>
      <mesh material={m.brass} position-y={0.17} castShadow>
        <cylinderGeometry args={[0.27, 0.27, 0.26, 6]} />
      </mesh>
      <mesh material={m.steel} position-y={0.33} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 0.06, 24]} />
      </mesh>
    </group>
  )
}

// ---------- the D cell ----------
const CAN: P[] = [
  [1.62, 0.1],
  [1.7, 0.1],
  [1.7, 5.95],
  [0.55, 5.95],
  [0.55, 6.1],
  [0, 6.1],
  [0, 6.03],
  [0.48, 6.03],
  [0.48, 5.88],
  [1.62, 5.88],
]
const SEAL: P[] = [
  [0.075, 0.12],
  [1.62, 0.12],
  [1.62, 0.55],
  [1.15, 0.55],
  [1.1, 0.62],
  [0.075, 0.62],
]

function Sleeve({ live }: { live: CutState }) {
  // the printed wrapper, as two half-cylinders so the front half can slide off with the rest
  const m = materials()
  const fade = useMemo(() => {
    const f = m.label.clone()
    f.transparent = true
    return f
  }, [m.label])
  const gone = useRef<THREE.Group>(null)
  useFrame(() => {
    const k = live.cutBattery ?? 0
    if (gone.current) {
      gone.current.visible = k < 0.995
      gone.current.position.set(-k * 4, k * 1.4, 0)
      fade.opacity = (1 - k) ** 1.5
    }
  })
  return (
    <group position-y={3.02}>
      <mesh material={m.label} castShadow receiveShadow>
        <cylinderGeometry args={[1.716, 1.716, 5.7, 72, 1, true, 0, Math.PI]} />
      </mesh>
      <group ref={gone}>
        <mesh material={fade} castShadow>
          <cylinderGeometry args={[1.716, 1.716, 5.7, 72, 1, true, Math.PI, Math.PI]} />
        </mesh>
      </group>
    </group>
  )
}

function Battery({ live }: { live: CutState }) {
  const m = materials()
  const c = { live, cut: 'cutBattery', slide: 4 }
  return (
    <group position={BAT} quaternion={LYING}>
      <CutPart poly={ring(0, 1.55, 0, 0.12)} mat={m.steel} {...c} />
      <CutPart poly={CAN} mat={m.steel} {...c} />
      <CutPart poly={SEAL} mat={m.nylon} {...c} />
      <CutPart poly={ring(1.15, 1.62, 0.55, 5.6)} mat={m.mno2} {...c} round={0.005} />
      <CutPart poly={ring(1.1, 1.15, 0.5, 5.62)} mat={m.paper} {...c} round={0.004} />
      <CutPart poly={ring(0.08, 1.1, 0.62, 5.5)} mat={m.zinc} {...c} round={0.01} />
      <CutPart poly={ring(0, 0.075, 0.12, 4.9)} mat={m.brass} {...c} round={0.01} segments={24} />
      <Sleeve live={live} />
    </group>
  )
}

// ---------- the knife switch ----------
function KnifeSwitch({ live }: { live: CutState }) {
  const m = materials()
  const blade = useRef<THREE.Group>(null)
  useFrame(() => {
    if (blade.current) blade.current.rotation.z = (1 - (live.switch ?? 0)) * 1.05
  })
  const jaw = (x: number) => (
    <group position={[x, 0.6, 0]}>
      {[-0.11, 0.11].map((z) => (
        <mesh key={z} position={[0, 0.48, z]} material={m.brass} castShadow receiveShadow>
          <boxGeometry args={[0.55, 0.96, 0.07]} />
        </mesh>
      ))}
      <mesh position={[0, 0.03, 0]} material={m.brass} castShadow receiveShadow>
        <boxGeometry args={[0.8, 0.06, 0.6]} />
      </mesh>
    </group>
  )
  return (
    <group position={SW}>
      <mesh position-y={0.3} material={m.slate} castShadow receiveShadow>
        <boxGeometry args={[6.6, 0.6, 2.6]} />
      </mesh>
      {jaw(-2.2)}
      {jaw(2.2)}
      {/* straps from the posts to the jaws */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 2.65, 0.62, 0.35]} material={m.brass} castShadow receiveShadow>
          <boxGeometry args={[0.9, 0.04, 0.5]} />
        </mesh>
      ))}
      <Post at={[-2.95, 0.6, 0.55]} />
      <Post at={[2.95, 0.6, 0.55]} />
      <mesh position={[-2.2, 1.28, 0]} rotation-x={Math.PI / 2} material={m.steel} castShadow>
        <cylinderGeometry args={[0.07, 0.07, 0.36, 16]} />
      </mesh>
      <group ref={blade} position={[-2.2, 1.28, 0]}>
        <mesh position={[2.25, 0, 0]} material={m.brass} castShadow receiveShadow>
          <boxGeometry args={[4.5, 0.42, 0.11]} />
        </mesh>
        <mesh position={[4.45, 0.55, 0]} material={m.ebony} castShadow>
          <cylinderGeometry args={[0.16, 0.2, 1.1, 24]} />
        </mesh>
        <mesh position={[4.45, 1.15, 0]} material={m.ebony} castShadow>
          <sphereGeometry args={[0.28, 24, 16]} />
        </mesh>
      </group>
    </group>
  )
}

// ---------- the torch bulb in its holder ----------
function threadProfile(): P[] {
  const out: P[] = [[0.44, 1.42]]
  let crest = false
  for (let y = 1.42; y <= 2.3 + 1e-6; y += 0.09) {
    out.push([crest ? 0.51 : 0.47, y])
    crest = !crest
  }
  out.push([0.47, 2.3], [0.44, 2.3])
  return out
}

function glassProfile(): P[] {
  // neck, then a sphere; outer surface up, inner surface back down
  const cy = 3.25
  const R = 0.62
  const t = 0.025
  const outer: P[] = [[0.45, 2.28], [0.46, 2.62]]
  const inner: P[] = [[0.45 - t, 2.28], [0.46 - t, 2.62]]
  const a0 = -Math.asin((cy - 2.75) / R)
  for (let i = 0; i <= 24; i++) {
    const a = a0 + (i / 24) * (Math.PI / 2 - a0)
    outer.push([R * Math.cos(a), cy + R * Math.sin(a)])
    inner.push([(R - t) * Math.cos(a), cy + (R - t) * Math.sin(a)])
  }
  return [...outer, ...inner.reverse()]
}

function Filament({ live }: { live: CutState }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8f8a84', metalness: 0.9, roughness: 0.35, emissive: new THREE.Color('#ffae5c'), emissiveIntensity: 0 }), [])
  const geo = useMemo(() => {
    const pts: THREE.Vector3[] = []
    const turns = 16
    const n = turns * 24
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const a = t * turns * Math.PI * 2
      const z = -0.26 + t * 0.52
      const sag = -Math.sin(t * Math.PI) * 0.05
      pts.push(new THREE.Vector3(Math.cos(a) * 0.036, FILAMENT_Y + sag + Math.sin(a) * 0.036, z))
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.0065, 6, false)
  }, [])
  const leads = useMemo(
    () =>
      [-1, 1].map((s) => {
        const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 2.9, s * 0.11), new THREE.Vector3(0, 3.15, s * 0.2), new THREE.Vector3(0, FILAMENT_Y, s * 0.27)])
        return new THREE.TubeGeometry(c, 24, 0.012, 8, false)
      }),
    [],
  )
  const light = useRef<THREE.PointLight>(null)
  useFrame(({ clock }) => {
    const g = live.glow ?? 0
    const flicker = 1 + Math.sin(clock.elapsedTime * 37) * 0.01
    mat.emissiveIntensity = g * g * 6 * flicker
    if (light.current) light.current.intensity = g * 6 * flicker
  })
  const m = materials()
  return (
    <group>
      <mesh geometry={geo} material={mat} />
      {leads.map((g, i) => (
        <mesh key={i} geometry={g} material={m.steel} />
      ))}
      <pointLight ref={light} position={[-0.3, FILAMENT_Y, 0]} color="#ffb36b" intensity={0} distance={0} decay={2} />
    </group>
  )
}

function Bulb({ live }: { live: CutState }) {
  const m = materials()
  const c = { live, cut: 'cutBulb', slide: 1.8 }
  const threads = useMemo(threadProfile, [])
  const glass = useMemo(glassProfile, [])
  const holder: P[] = [
    [0.57, 1.2],
    [0.86, 1.2],
    [0.86, 2.08],
    [0.78, 2.24],
    [0.57, 2.24],
  ]
  return (
    <group>
      <mesh position={[BULB.x, 0.6, BULB.z]} material={m.oakBlock} castShadow receiveShadow>
        <boxGeometry args={[4.4, 1.2, 3]} />
      </mesh>
      <Post at={[BULB.x - 1.6, 1.2, BULB.z + 0.9]} />
      <Post at={[BULB.x + 1.6, 1.2, BULB.z + 0.9]} />
      <group position={BULB} quaternion={STANDING}>
        <CutPart poly={holder} mat={m.ceramic} {...c} />
        <CutPart poly={ring(0.52, 0.565, 1.38, 2.2)} mat={m.brass} {...c} round={0.006} />
        <CutPart poly={ring(0, 0.18, 1.2, 1.3)} mat={m.brass} {...c} round={0.01} />
        <CutPart poly={ring(0, 0.14, 1.27, 1.34)} mat={m.steel} {...c} round={0.01} />
        <CutPart poly={ring(0, 0.4, 1.33, 1.42)} mat={m.blackGlass} {...c} round={0.01} />
        <CutPart poly={threads} mat={m.brass} {...c} round={0.006} />
        <CutPart poly={ring(0, 0.12, 2.3, 2.92)} mat={m.glass} {...c} cast={false} />
        <CutPart poly={glass} mat={m.glass} {...c} round={0.004} segments={96} cast={false} />
        <Filament live={live} />
      </group>
    </group>
  )
}

// ---------- wires and the cut-open run ----------
const WIRE_A: V3[] = [
  [-1.75, 1.75, -1],
  [-1.15, 1.05, 0.2],
  [-1.6, 0.14, 2.5],
  [-2.2, 0.14, 4.6],
  [-2.1, 0.14, 6.4],
  [-1.45, 0.75, 7.05],
]
const WIRE_B1: V3[] = [
  [4.45, 0.75, 7.05],
  [4.85, 0.14, 7.7],
  [5.2, 0.14, 8.2],
  [5.6, 0.14, 8.2],
]
const WIRE_B2: V3[] = [
  [8.6, 0.14, 8.2],
  [9.1, 0.14, 8.15],
  [9.9, 0.14, 6.4],
  [9.4, 0.14, 1.0],
  [7.4, 0.14, -2.8],
  [6.55, 0.6, -4.3],
  [6.1, 1.4, -4.6],
]
const WIRE_C: V3[] = [
  [2.9, 1.4, -4.6],
  [2.3, 0.14, -3.7],
  [-1, 0.14, -3.4],
  [-6, 0.14, -3.6],
  [-8.8, 0.14, -2.7],
  [-9.05, 0.95, -1.4],
  [-8.3, 1.75, -1],
]

function WireRun({ live }: { live: CutState }) {
  const m = materials()
  const c = { live, cut: 'cutWire', slide: 0.6 }
  return (
    <group position={WIRE_CUT} quaternion={LYING}>
      <CutPart poly={ring(0, 0.062, 0, WIRE_LEN)} mat={m.copper} {...c} round={0.004} segments={40} />
      <CutPart poly={ring(0.066, R_WIRE, 0, WIRE_LEN)} mat={m.redPvc} {...c} round={0.006} segments={40} />
    </group>
  )
}

// ---------- the push: a pulse of light that races round the loop when the switch closes ----------
// (Infinite Desk shows current as light running along the wire.) The pulse stands for the electric push,
// which crosses the circuit at nearly the speed of light; the electrons themselves only creep.
const SWITCH_BRIDGE: V3[] = [
  [-1.45, 0.75, 7.05],
  [-0.9, 1.32, 6.55],
  [3.9, 1.32, 6.55],
  [4.45, 0.75, 7.05],
]
const SECTION: V3[] = [
  [WIRE_CUT.x, WIRE_CUT.y, WIRE_CUT.z],
  [WIRE_CUT.x + WIRE_LEN / 2, WIRE_CUT.y, WIRE_CUT.z],
  [WIRE_CUT.x + WIRE_LEN, WIRE_CUT.y, WIRE_CUT.z],
]
const BULB_BRIDGE: V3[] = [
  [6.1, 1.4, -4.6],
  [4.5, 1.0, -5.2],
  [2.9, 1.4, -4.6],
]

const pulseVert = `
varying float vU;
uniform float uStart;
uniform float uSpan;
void main() {
  vU = uStart + uv.x * uSpan;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const pulseFrag = `
varying float vU;
uniform float uHead;
uniform float uSteady;
uniform float uTime;
void main() {
  float d = vU - uHead;
  float band = exp(-d * d * 900.0) + 0.5 * exp(-max(-d, 0.0) * 18.0) * step(d, 0.0) * step(0.0, uHead) * (1.0 - step(1.0, uHead));
  float ripple = 0.6 + 0.4 * sin(vU * 260.0 - uTime * 6.0);
  float k = band * 2.6 + uSteady * ripple * 0.22;
  gl_FragColor = vec4(vec3(0.62, 0.86, 1.0) * k * 2.2, clamp(k, 0.0, 1.0));
}`

function Pulse({ live }: { live: CutState }) {
  const runs = useMemo(() => {
    const paths = [WIRE_A, SWITCH_BRIDGE, WIRE_B1, SECTION, WIRE_B2, BULB_BRIDGE, WIRE_C].map((pts) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'))
    const lens = paths.map((c) => c.getLength())
    const total = lens.reduce((a, b) => a + b, 0)
    let at = 0
    return paths.map((c, i) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: pulseVert,
        fragmentShader: pulseFrag,
        uniforms: { uStart: { value: at / total }, uSpan: { value: lens[i] / total }, uHead: { value: -1 }, uSteady: { value: 0 }, uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
      at += lens[i]
      return { geo: new THREE.TubeGeometry(c, Math.max(40, Math.round(lens[i] * 14)), R_WIRE * 1.22, 10, false), mat, section: i === 3 }
    })
  }, [])
  const head = useRef(-1)
  const was = useRef(0)
  const meshes = useRef<(THREE.Mesh | null)[]>([])
  useFrame(({ clock }, dt) => {
    const sw = live.switch ?? 0
    if (sw > 0.92 && was.current <= 0.92) head.current = 0 // switch just closed: send the push round
    was.current = sw
    if (head.current >= 0) head.current += dt / 0.7
    if (head.current > 1.15) head.current = -1
    runs.forEach((r, i) => {
      r.mat.uniforms.uHead.value = head.current
      r.mat.uniforms.uSteady.value = (live.flow ?? 0) * sw
      r.mat.uniforms.uTime.value = clock.elapsedTime
      const m = meshes.current[i]
      if (m) m.visible = !(r.section && (live.cutWire ?? 0) > 0.05)
    })
  })
  return (
    <>
      {runs.map((r, i) => (
        <mesh key={i} ref={(m) => void (meshes.current[i] = m)} geometry={r.geo} material={r.mat} renderOrder={5} />
      ))}
    </>
  )
}

// ---------- electrons: a jiggle that never stops, and a slow drift while current flows ----------
function Electrons({ live, count, place, cut, drift }: { live: CutState; count: number; place: (r: () => number) => THREE.Vector3; cut: string; drift?: { from: number; to: number } }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const seeds = useMemo(() => {
    let s = count * 97 + 13
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    return Array.from({ length: count }, () => ({ base: place(r), ph: [r() * 9, r() * 9, r() * 9] }))
  }, [count, place])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#8fe0ff').multiplyScalar(3.2), toneMapped: false, transparent: true }), [])
  const offset = useRef(0)
  const tmp = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }, dt) => {
    const mesh = ref.current
    if (!mesh) return
    const k = live[cut] ?? 0
    mesh.visible = k > 0.4
    mat.opacity = THREE.MathUtils.smoothstep(k, 0.4, 0.95)
    offset.current += (live.flow ?? 0) * dt * 0.16
    const t = clock.elapsedTime
    seeds.forEach((e, i) => {
      let x = e.base.x
      if (drift) {
        const span = drift.to - drift.from
        x = drift.from + ((((x - drift.from - offset.current * Math.sign(span) * Math.abs(span) * 0.25) % span) + span) % span)
      }
      const j = 0.006
      tmp.position.set(x + Math.sin(t * 23 + e.ph[0]) * j, e.base.y + Math.sin(t * 29 + e.ph[1]) * j, e.base.z)
      tmp.scale.setScalar(0.85 + 0.15 * Math.sin(t * 3 + e.ph[2]))
      tmp.updateMatrix()
      mesh.setMatrixAt(i, tmp.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} material={mat} frustumCulled={false}>
      <sphereGeometry args={[0.0065, 10, 8]} />
    </instancedMesh>
  )
}

const wireElectron = (r: () => number) => new THREE.Vector3(WIRE_CUT.x + 0.05 + r() * (WIRE_LEN - 0.1), WIRE_CUT.y + (r() * 2 - 1) * 0.05, WIRE_CUT.z + 0.012)
// crowded towards the negative end of the zinc
const cellElectron = (r: () => number) => new THREE.Vector3(BAT.x + 0.7 + 4.7 * r() ** 2.2, BAT.y + (r() * 2 - 1) * 1.02, BAT.z + 0.015)

function Scene({ live }: { live: CutState }) {
  return (
    <Studio extent={26}>
      <Battery live={live} />
      <KnifeSwitch live={live} />
      <Bulb live={live} />
      <Wire pts={WIRE_A} mat={materials().redPvc} />
      <Wire pts={WIRE_B1} mat={materials().redPvc} />
      <Wire pts={WIRE_B2} mat={materials().redPvc} />
      <Wire pts={WIRE_C} mat={materials().blackPvc} />
      <Lug at={[-1.75, 1.75, -1]} />
      <Lug at={[-8.3, 1.75, -1]} />
      <WireRun live={live} />
      <Pulse live={live} />
      <Electrons live={live} count={90} place={wireElectron} cut="cutWire" drift={{ from: WIRE_CUT.x + WIRE_LEN - 0.05, to: WIRE_CUT.x + 0.05 }} />
      <Electrons live={live} count={120} place={cellElectron} cut="cutBattery" />
    </Studio>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  copper: { at: [7.6, 0.02, 8.25], text: 'Copper' },
  insulation: { at: [6.4, 0.34, 8.22], text: 'Plastic insulation' },
  zinc: { at: [-5.6, 1.75, -0.95], text: 'Zinc' },
  mno2: { at: [-4.3, 3.15, -0.95], text: 'Manganese dioxide' },
  negative: { at: [-7.6, 0.45, -0.9], text: 'Negative end' },
  tungsten: { at: [4.5, FILAMENT_Y + 0.22, -5.48], text: 'Tungsten coil' },
}

// ---------- the script ----------
const C = (x: number, y: number, z: number): V3 => [x, y, z]

export const circuitShort: ShortDef = {
  id: 'bulb',
  title: 'How a bulb lights up instantly',
  lab: 'engine:circuits',
  tryLabel: 'Build your own circuit',
  initial: { switch: 0, glow: 0, flow: 0, cutBattery: 0, cutWire: 0, cutBulb: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [2, 33, 40], look: [-0.5, 1.5, 0.5], fov: 24 },
    // shown as the explanation's setup (the engine's numbers are in the lab beside it)
    map: () => ({ switch: 1, glow: 1, flow: 1, cutWire: 1 }),
    // This scene tells the explainer's story; it can't show the engine's own setups (three launches from the ground /
    // networks of several resistors and cells), so the live lab uses the engine's figure, which follows every slider.
    supports: () => false,
  },
  toby: { h: 14, at: [-15, 0, 7], lookAt: [-4, 2, 0] },
  shots: [
    { say: 'Why does a bulb light up the instant you flip the switch?', cam: [C(2, 33, 40), C(0.5, 30, 36)], look: [C(-0.5, 1.5, 0.5), C(-0.5, 1.3, 0.5)], fov: 22, focus: 40, toby: true },
    { say: 'Close it,', cam: [C(6.5, 8, 18.5), C(5.4, 6.4, 16)], look: C(2.6, 1.2, 6.5), fov: 24, focus: 6, cue: { at: 0.35, set: { switch: 1, glow: 1, flow: 1 } } },
    { say: 'and the light is on. Instantly.', cam: [C(6.6, 4.9, 1.2), C(5.9, 4.3, -0.4)], look: C(4.5, 2.6, -5.5), fov: 24, focus: 3 },
    { say: "You'd think electrons race from the battery to the bulb.", cam: [C(-11, 14, 27), C(-8.5, 12, 23.5)], look: C(1, 1.5, 0), fov: 22, focus: 30, toby: true },
    { say: 'But cut the wire open,', cam: [C(9, 2.8, 15.5), C(8.2, 1.9, 13.2)], look: C(7.1, 0.2, 8.2), fov: 22, focus: 2.5, cue: { at: 0.2, set: { cutWire: 1 } }, tags: ['copper', 'insulation'] },
    { say: 'and they barely move.', cam: [C(8.3, 1.4, 11.8), C(7.9, 1.0, 10.8)], look: C(7.1, 0.14, 8.2), fov: 22, focus: 1.2 },
    { say: 'Each one jiggles about fast, but drifts along slower than a snail.', cam: [C(7.45, 0.8, 10.3), C(7.25, 0.58, 9.55)], look: C(7.15, 0.14, 8.2), fov: 20, focus: 0.5 },
    { say: 'The trick? The wire is already full of electrons.', cam: [C(4.6, 2.3, 12.6), C(5.3, 1.7, 11.4)], look: C(6.7, 0.15, 8.2), fov: 22, focus: 1.6, set: { switch: 0, glow: 0, flow: 0 } },
    { say: 'Close the switch, and a push races round the loop at nearly the speed of light.', cam: [C(9, 25, 31), C(8, 22, 27.5)], look: C(3, 1.5, 1), fov: 22, focus: 30, cue: { at: 0.18, set: { switch: 1, glow: 1, flow: 1 } } },
    { say: 'Every electron starts moving at once, like water in a full pipe.', cam: [C(7.6, 1.1, 11.2), C(7.3, 0.75, 10.1)], look: C(7.1, 0.14, 8.2), fov: 20, focus: 0.8 },
    { say: 'The push comes from the battery.', cam: [C(-2, 8.5, 12.5), C(-3.2, 7, 10.6)], look: C(-5, 1.75, -1), fov: 24, focus: 8, cue: { at: 0.25, set: { cutBattery: 1 } } },
    { say: 'Inside, zinc and manganese dioxide react,', cam: [C(-4.6, 5.2, 9.5), C(-4.9, 4.4, 8.2)], look: C(-5, 1.75, -1), fov: 24, focus: 3, tags: ['zinc', 'mno2'] },
    { say: 'piling up electrons at the negative end.', cam: [C(-8.2, 3.0, 5.6), C(-7.7, 2.5, 4.6)], look: C(-7.0, 1.75, -1), fov: 24, focus: 2.5, tags: ['negative'] },
    { say: 'That imbalance is the voltage: the push that drives them round the loop.', cam: [C(-15, 18, 24), C(-6, 20, 31)], look: [C(-1, 1.5, 0), C(0, 1.5, 0)], fov: 22, focus: 30 },
    { say: 'In the bulb, the path squeezes into a thin tungsten coil.', cam: [C(5.9, 4.7, -0.3), C(5.2, 4.05, -1.9)], look: C(4.5, 3.3, -5.5), fov: 24, focus: 2, cue: { at: 0.2, set: { cutBulb: 1 } }, tags: ['tungsten'] },
    { say: 'Electrons crash into its atoms, and the coil gets incredibly hot.', cam: [C(4.95, 3.7, -3.4), C(4.72, 3.5, -4.1)], look: C(4.5, FILAMENT_Y, -5.5), fov: 22, focus: 0.6 },
    { say: 'Hot enough to glow.', cam: [C(4.6, 3.45, -4.2), C(4.55, 3.4, -4.6)], look: C(4.5, FILAMENT_Y - 0.02, -5.5), fov: 20, focus: 0.4 },
    { say: 'Open the switch, the push stops, and the light goes out.', cam: [C(3, 31, 38), C(2, 33, 40.5)], look: C(0, 1.5, 0.5), fov: 22, focus: 40, cue: { at: 0.4, set: { switch: 0, glow: 0, flow: 0 } } },
    { say: 'Now build your own circuit in the lab.', cam: [C(-6, 26, 36), C(-9, 24, 33)], look: C(0, 1.5, 0), fov: 22, focus: 40, set: { cutBattery: 0, cutBulb: 0, cutWire: 0 }, toby: true },
  ],
}
