// Short: what fills the space between charges. Two polished metal balls on acrylic stands, one charged
// positive and one negative. Field lines are traced from Coulomb's law (E = Σ kq r̂/r²): they leave the
// positive ball and end on the negative one, crowding where the field is strongest. A small positive
// test charge is pushed along a line. Make both positive and the lines turn away from each other, with a
// point in the middle where the pushes cancel to zero. Units are centimetres.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { materials, type CutState } from './cutaway'
import { glowMat, Studio, Tags } from './studio'
import type { ShortDef, V3 } from './types'

const Y = 14
const D = 7 // half the distance between the balls
const R = 1.6
const A = new THREE.Vector3(-D, Y, 0)
const B = new THREE.Vector3(D, Y, 0)

function field(p: THREE.Vector3, qb: number, out: THREE.Vector3) {
  out.set(0, 0, 0)
  for (const [c, q] of [
    [A, 1],
    [B, qb],
  ] as const) {
    const d = p.clone().sub(c)
    const r = d.length()
    out.addScaledVector(d, q / (r * r * r))
  }
  return out
}

/** Field lines leaving the charges with q > 0, traced step by step. */
function traceLines(qb: number) {
  const starts: THREE.Vector3[][] = []
  const n = 26
  const sources = qb > 0 ? [A, B] : [A]
  for (const src of sources) {
    for (let i = 0; i < n; i++) {
      // directions spread evenly over a sphere
      const yv = 1 - (2 * (i + 0.5)) / n
      const rr = Math.sqrt(1 - yv * yv)
      const th = i * 2.39996
      const dir = new THREE.Vector3(Math.cos(th) * rr, yv, Math.sin(th) * rr)
      const p = src.clone().addScaledVector(dir, R + 0.15)
      const pts = [p.clone()]
      const e = new THREE.Vector3()
      for (let s = 0; s < 700; s++) {
        field(p, qb, e)
        if (e.lengthSq() < 1e-12) break
        p.addScaledVector(e.normalize(), 0.16)
        if (p.y < 0.4) break
        pts.push(p.clone())
        if (qb < 0 && p.distanceTo(B) < R + 0.1) break
        if (p.distanceTo(A.clone().lerp(B, 0.5)) > 30) break
      }
      if (pts.length > 4) starts.push(pts)
    }
  }
  return starts
}

function Lines({ live, qb, show }: { live: CutState; qb: number; show: (l: CutState) => number }) {
  const lines = useMemo(() => {
    const mat = glowMat('#8fd8ff', 1.6, 0)
    return {
      mat,
      geos: traceLines(qb).map((pts) => {
        const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(400, pts.length), 0.045, 6, false)
        return g
      }),
    }
  }, [qb])
  const grow = useRef(0)
  useFrame((_, dt) => {
    const k = show(live)
    lines.mat.opacity = k * 0.85
    grow.current = k > 0.05 ? Math.min(1, grow.current + dt * 0.45) : 0
    lines.geos.forEach((g) => {
      const total = g.index ? g.index.count : 0
      g.setDrawRange(0, Math.floor(total * grow.current))
    })
  })
  return (
    <>
      {lines.geos.map((g, i) => (
        <mesh key={i} geometry={g} material={lines.mat} />
      ))}
    </>
  )
}

function TestCharge({ live }: { live: CutState }) {
  // a tiny positive charge, released just off the axis, pushed along the field
  const ref = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => glowMat('#ffcf7a', 3, 0), [])
  const p = useRef(new THREE.Vector3(-D + R + 0.4, Y + 1.0, 0.6))
  const e = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, dt) => {
    const k = live.test ?? 0
    mat.opacity = k
    if (!ref.current) return
    ref.current.visible = k > 0.02
    if (k < 0.5) {
      p.current.set(-D + R + 0.4, Y + 1.0, 0.6)
    } else if (p.current.distanceTo(B) > R + 0.3) {
      field(p.current, -1, e)
      p.current.addScaledVector(e.normalize(), dt * 3.2)
    } else {
      p.current.set(-D + R + 0.4, Y + 1.0, 0.6)
    }
    ref.current.position.copy(p.current)
  })
  return (
    <mesh ref={ref} material={mat}>
      <sphereGeometry args={[0.28, 16, 12]} />
    </mesh>
  )
}

function Ball({ at, live, sign }: { at: THREE.Vector3; live: CutState; sign: 'pos' | 'flip' }) {
  const m = materials()
  const band = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.35, emissive: new THREE.Color('#000000') }), [])
  const red = useMemo(() => new THREE.Color('#d23a2f'), [])
  const blue = useMemo(() => new THREE.Color('#2d6fd8'), [])
  useFrame(() => {
    const k = sign === 'pos' ? 1 : (live.pair ?? 0)
    band.color.copy(blue).lerp(red, k)
    band.emissive.copy(band.color).multiplyScalar(0.35)
  })
  const acrylic = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#f2f8fa', roughness: 0.05, transparent: true, opacity: 0.45, clearcoat: 1 }), [])
  return (
    <group position={[at.x, 0, at.z]}>
      <mesh position={[0, 0.5, 0]} material={m.slate} castShadow receiveShadow>
        <cylinderGeometry args={[3, 3.3, 1, 48]} />
      </mesh>
      <mesh position={[0, (1 + Y - R) / 2, 0]} material={acrylic} castShadow>
        <cylinderGeometry args={[0.45, 0.45, Y - R - 1, 24]} />
      </mesh>
      <mesh position={[0, Y, 0]} material={m.steel} castShadow>
        <sphereGeometry args={[R, 64, 48]} />
      </mesh>
      <mesh position={[0, Y, 0]} rotation-x={Math.PI / 2} material={band}>
        <torusGeometry args={[R + 0.02, 0.12, 12, 64]} />
      </mesh>
    </group>
  )
}

function Neutral({ live }: { live: CutState }) {
  const mat = useMemo(() => glowMat('#ffffff', 2, 0), [])
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    mat.opacity = (live.neutral ?? 0) * 0.9
    if (ref.current) ref.current.scale.setScalar(0.5 + Math.sin(clock.elapsedTime * 3) * 0.08)
  })
  return (
    <mesh ref={ref} position={[0, Y, 0]} material={mat}>
      <ringGeometry args={[0.7, 0.8, 40]} />
    </mesh>
  )
}

const TAGS: Record<string, { at: V3; text: string }> = {
  pos: { at: [-D, Y + R + 1.4, 0], text: 'Positive' },
  neg: { at: [D, Y + R + 1.4, 0], text: 'Negative' },
  pos2: { at: [D, Y + R + 1.4, 0], text: 'Now positive too' },
  zero: { at: [0, Y - 1.8, 0], text: 'Pushes cancel: zero' },
}

/** Field lines from any set of charges (µC): from each positive charge, as many lines as its size. */
function traceCharges(charges: { c: THREE.Vector3; q: number }[]) {
  const maxQ = Math.max(...charges.map((x) => Math.abs(x.q)), 1e-9)
  const pos = charges.filter((x) => x.q > 0)
  const sources = pos.length ? pos : charges.filter((x) => x.q < 0)
  const sign = pos.length ? 1 : -1 // from negatives only: trace against the field
  const e = new THREE.Vector3()
  const fieldAt = (p: THREE.Vector3) => {
    e.set(0, 0, 0)
    for (const x of charges) {
      const d = p.clone().sub(x.c)
      const r = d.length()
      e.addScaledVector(d, x.q / (r * r * r))
    }
    return e
  }
  const lines: THREE.Vector3[][] = []
  for (const src of sources) {
    const n = Math.max(6, Math.round((26 * Math.abs(src.q)) / maxQ))
    for (let i = 0; i < n; i++) {
      const yv = 1 - (2 * (i + 0.5)) / n
      const rr = Math.sqrt(1 - yv * yv)
      const th = i * 2.39996
      const p = src.c.clone().addScaledVector(new THREE.Vector3(Math.cos(th) * rr, yv, Math.sin(th) * rr), R + 0.15)
      const pts = [p.clone()]
      for (let s = 0; s < 700; s++) {
        const f = fieldAt(p)
        if (f.lengthSq() < 1e-14) break
        p.addScaledVector(f.normalize(), 0.16 * sign)
        if (p.y < 0.4) break
        pts.push(p.clone())
        if (charges.some((x) => x !== src && x.q * src.q < 0 && p.distanceTo(x.c) < R + 0.1)) break
        if (p.distanceTo(src.c) > 30) break
      }
      if (pts.length > 4) lines.push(pts)
    }
  }
  return lines
}

function LiveLines({ q1, q2, d }: { q1: number; q2: number; d: number }) {
  const mat = useMemo(() => glowMat('#8fd8ff', 1.6, 0.85), [])
  const geos = useMemo(() => {
    const charges = [{ c: new THREE.Vector3(-d, Y, 0), q: q1 }]
    if (Math.abs(q2) > 1e-9) charges.push({ c: new THREE.Vector3(d, Y, 0), q: q2 })
    return traceCharges(charges).map((pts) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(400, pts.length), 0.045, 6, false))
  }, [q1, q2, d])
  return (
    <>
      {geos.map((g, i) => (
        <mesh key={i} geometry={g} material={mat} />
      ))}
    </>
  )
}

function LiveBall({ x, q }: { x: number; q: number }) {
  const m = materials()
  const acrylic = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#f2f8fa', roughness: 0.05, transparent: true, opacity: 0.45, clearcoat: 1 }), [])
  const col = q > 0 ? '#d23a2f' : '#2d6fd8'
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, 0.5, 0]} material={m.slate} castShadow receiveShadow>
        <cylinderGeometry args={[3, 3.3, 1, 48]} />
      </mesh>
      <mesh position={[0, (1 + Y - R) / 2, 0]} material={acrylic} castShadow>
        <cylinderGeometry args={[0.45, 0.45, Y - R - 1, 24]} />
      </mesh>
      <mesh position={[0, Y, 0]} material={m.steel} castShadow>
        <sphereGeometry args={[R, 64, 48]} />
      </mesh>
      <mesh position={[0, Y, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[R + 0.02, 0.12, 12, 64]} />
        <meshStandardMaterial color={col} emissive={col} emissiveIntensity={0.35} roughness={0.35} />
      </mesh>
    </group>
  )
}

function Scene({ live }: { live: CutState }) {
  if (live.liveMode) {
    // the engine's charges and separation (drawn to fit the desk)
    const d = live.D ?? D
    return (
      <Studio extent={30}>
        <LiveBall x={-d} q={live.q1 ?? 1} />
        {Math.abs(live.q2 ?? 0) > 1e-9 && <LiveBall x={d} q={live.q2 ?? -1} />}
        <LiveLines q1={live.q1 ?? 1} q2={live.q2 ?? -1} d={d} />
      </Studio>
    )
  }
  return (
    <Studio extent={30}>
      <Ball at={A} live={live} sign="pos" />
      <Ball at={B} live={live} sign="flip" />
      <Lines live={live} qb={-1} show={(l) => (l.lines ?? 0) * (1 - (l.pair ?? 0))} />
      <Lines live={live} qb={1} show={(l) => (l.lines ?? 0) * (l.pair ?? 0)} />
      <TestCharge live={live} />
      <Neutral live={live} />
    </Studio>
  )
}

const C = (x: number, y: number, z: number): V3 => [x, y, z]

export const fieldsShort: ShortDef = {
  id: 'field',
  title: 'What fills the space between charges',
  lab: 'engine:fields',
  tryLabel: 'Move the charges yourself',
  initial: { lines: 0, test: 0, pair: 0, neutral: 0 },
  Scene: ({ live, tags }) => (
    <>
      <Scene live={live} />
      <Tags tags={TAGS} show={tags} />
    </>
  ),
  live: {
    view: { cam: [3, 24, 56], look: [0, 12, 0], fov: 30 },
    map: (p) => {
      const single = p.arrangement === 'single'
      return {
        q1: Number(p.q1_uc ?? 2),
        q2: single ? 0 : Number(p.q2_uc ?? -2),
        D: Math.min(16, Math.max(3, Number(p.separation ?? 0.2) * 35)),
      }
    },
  },
  toby: { h: 20, at: [17, 0, 6], lookAt: [0, 14, 0] },
  shots: [
    { say: 'Two metal balls. One positive, one negative. What is between them?', cam: [C(3, 22, 52), C(1, 20, 45)], look: C(0, 11, 0), fov: 30, focus: 40, tags: ['pos', 'neg'], toby: true },
    { say: "You'd think: nothing. Just air.", cam: [C(-2, 15, 20), C(-1, 15, 17)], look: C(0, Y, 0), fov: 28, focus: 10, toby: true },
    { say: 'But the space is filled with an electric field.', cam: [C(4, 24, 40), C(2, 22, 36)], look: C(0, Y, 0), fov: 30, focus: 30, cue: { at: 0.15, set: { lines: 1 } } },
    { say: 'Each line shows which way a tiny positive charge would be pushed.', cam: [C(-6, 17, 16), C(-4, 16.5, 14)], look: C(-2, Y + 1, 0), fov: 28, focus: 6, cue: { at: 0.25, set: { test: 1 } } },
    { say: 'Out of the positive ball, and into the negative one.', cam: [C(2, 19, 24), C(1, 18, 21)], look: C(0, Y + 1, 0), fov: 30, focus: 14 },
    { say: 'Where the lines crowd together, near the balls, the push is strongest.', cam: [C(-10, 16, 9), C(-9, 15.5, 7.5)], look: C(-D + 1, Y, 0), fov: 28, focus: 4 },
    { say: 'Now make both balls positive.', cam: [C(8, 18, 16), C(7.5, 17, 13.5)], look: C(D, Y, 0), fov: 28, focus: 6, set: { test: 0 }, cue: { at: 0.35, set: { pair: 1 } }, tags: ['pos2'] },
    { say: 'The lines turn away from each other. Nothing reaches across.', cam: [C(0, 30, 38), C(0, 28, 34)], look: C(0, Y, 0), fov: 30, focus: 30 },
    { say: 'In the middle, the two pushes cancel out to zero.', cam: [C(0, 16, 12), C(0, 15.5, 10)], look: C(0, Y, 0), fov: 28, focus: 4, cue: { at: 0.3, set: { neutral: 1 } }, tags: ['zero'] },
    { say: 'Opposites pull together. Likes push apart. And the field is what does the pushing.', cam: [C(-14, 22, 40), C(-10, 21, 36)], look: C(0, Y - 1, 0), fov: 30, focus: 30, set: { neutral: 0 } },
    { say: 'Now move the charges yourself in the lab.', cam: [C(1, 20, 45), C(3, 22, 52)], look: C(0, 11, 0), fov: 30, focus: 40, toby: true },
  ],
}
