// The force grammar, the same for every force: a marker at the application point, a shaft and a
// clear head, a label with the TRUE magnitude (from the scene graph, never from the drawn length),
// a smooth growth, and a break mark when the arrow is drawn shorter than its scale would give.

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Decomposition, ForceDisplay, ForceRecord, FrameModel, Quantity } from '../scene/SceneGraph'
import { useLabel } from './labels'
import { clamp01, ease, type Poses } from './view'
import { ARROW, FORCE_COLORS, MOTION_COLORS } from './visualConfig'

const UP = new THREE.Vector3(0, 1, 0)

export function fmtN(v: number) {
  const a = Math.abs(v)
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2)
}

interface ArrowProps {
  color: string
  size: number // scene size, for the arrow's thickness
  alpha: number
  glow: boolean
  capped?: boolean
  dashed?: boolean
}

function ArrowBody({ color, size, alpha, glow, capped }: ArrowProps) {
  const r = ARROW.shaft * size
  return (
    <>
      <mesh name="marker">
        <sphereGeometry args={[ARROW.marker * size, 16, 12]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow ? ARROW.glow : 0.4} transparent opacity={alpha} toneMapped={!glow} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh name="shaftA">
        <cylinderGeometry args={[r, r, 1, 14]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow ? ARROW.glow : 0.4} transparent opacity={alpha} toneMapped={!glow} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh name="shaftB" visible={!!capped}>
        <cylinderGeometry args={[r, r, 1, 14]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow ? ARROW.glow : 0.4} transparent opacity={alpha} toneMapped={!glow} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh name="head">
        <coneGeometry args={[ARROW.headRadius * size, ARROW.headLength * size, 20]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow ? ARROW.glow : 0.5} transparent opacity={alpha} toneMapped={!glow} depthTest={false} depthWrite={false} />
      </mesh>
    </>
  )
}

/** Lay out an arrow group (built by ArrowBody) from `origin` along `dir` with drawn length `len`. */
function layoutArrow(g: THREE.Group, origin: THREE.Vector3, dir: THREE.Vector3, len: number, size: number, capped: boolean) {
  g.position.copy(origin)
  g.quaternion.setFromUnitVectors(UP, dir)
  const head = ARROW.headLength * size
  const shaft = Math.max(len - head, 1e-4)
  const a = g.getObjectByName('shaftA')!
  const b = g.getObjectByName('shaftB')!
  const h = g.getObjectByName('head')!
  if (capped) {
    const gap = ARROW.breakGap * size
    const part = Math.max((shaft - gap) / 2, 1e-4)
    a.scale.set(1, part, 1)
    a.position.set(0, part / 2, 0)
    b.scale.set(1, part, 1)
    b.position.set(0, part + gap + part / 2, 0)
  } else {
    a.scale.set(1, shaft, 1)
    a.position.set(0, shaft / 2, 0)
  }
  h.position.set(0, shaft + head / 2, 0)
  g.visible = len > 1e-4
}

export interface ForceArrowProps {
  force: ForceRecord
  display: ForceDisplay
  poses: Poses
  size: number
  revealedAt: number | null // performance.now() when revealed, or null
  alpha: number // from the mode blend / hierarchy
  glow: boolean
}

export function ForceArrow({ force, display, poses, size, revealedAt, alpha, glow }: ForceArrowProps) {
  const g = useRef<THREE.Group>(null)
  const color = FORCE_COLORS[force.kind]
  const dir = useMemo(() => new THREE.Vector3(...force.vector).normalize(), [force.vector])
  const offset = useMemo(() => new THREE.Vector3(...force.offset), [force.offset])
  const range = force.status === 'unique' || !force.range ? '' : ` (${force.range[0] === null ? '−∞' : fmtN(force.range[0])} to ${force.range[1] === null ? '∞' : fmtN(force.range[1])})`
  const text = `${force.symbol} = ${force.status === 'unique' ? fmtN(force.magnitude) : '?'} N${range}`
  const label = useLabel(`force:${force.id}`, text, color)
  const origin = useMemo(() => new THREE.Vector3(), [])
  const tip = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    if (!g.current) return
    const pose = poses.bodies.get(force.body)
    const active = force.regimes === null || force.regimes.includes(poses.regime)
    const grow = revealedAt === null ? 1 : ease((performance.now() - revealedAt) / 650)
    const show = active && alpha > 0.01 && !!pose
    g.current.visible = show
    label.visible = show
    if (!show || !pose) return
    origin.copy(pose.p).add(offset)
    const len = display.length * grow
    layoutArrow(g.current, origin, dir, len, size, display.capped)
    tip.copy(origin).addScaledVector(dir, len)
    label.anchor.copy(tip)
    label.alpha = alpha * clamp01((grow - 0.6) / 0.4)
  })
  return (
    <group ref={g}>
      <ArrowBody color={color} size={size} alpha={alpha} glow={glow} capped={display.capped} />
    </group>
  )
}

/** The signature sequence: axes rotate to the frame, dashed projections, components grow, values appear. */
export function VectorDecomposition({
  decomposition,
  force,
  display,
  frame,
  results,
  poses,
  size,
  start,
}: {
  decomposition: Decomposition
  force: ForceRecord
  display: ForceDisplay
  frame: FrameModel
  results: Quantity[]
  poses: Poses
  size: number
  start: number
}) {
  const axes = useRef<THREE.Group>(null)
  const compX = useRef<THREE.Group>(null)
  const compY = useRef<THREE.Group>(null)
  const F = useMemo(() => new THREE.Vector3(...force.vector), [force.vector])
  const ex = useMemo(() => new THREE.Vector3(...frame.axes[0]), [frame])
  const ey = useMemo(() => new THREE.Vector3(...frame.axes[1]), [frame])
  const qFrame = useMemo(() => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, new THREE.Vector3(...frame.axes[2]))), [ex, ey, frame])
  const byId = useMemo(() => new Map(results.map((q) => [q.id, q])), [results]) // results and inputs
  const cx = decomposition.components.find((c) => c.axis === 'x')
  const cy = decomposition.components.find((c) => c.axis === 'y')
  const val = (id?: string) => {
    const q = id ? byId.get(id) : undefined
    return q && q.value !== null ? `${fmtN(q.value)} ${q.unit}` : ''
  }
  const lx = useLabel(`decomp:x:${force.id}`, cx ? `${cx.symbol} = ${val(cx.result_id)}` : '', MOTION_COLORS.componentX)
  const ly = useLabel(`decomp:y:${force.id}`, cy ? `${cy.symbol} = ${val(cy.result_id)}` : '', MOTION_COLORS.componentY)
  const angleQ = decomposition.angle_result_id ? byId.get(decomposition.angle_result_id) : undefined
  const la = useLabel(`decomp:angle:${force.id}`, decomposition.angle_symbol ? `${decomposition.angle_symbol} = ${angleQ?.value ?? ''}°` : '', '#e8eef6', 'note')
  // lines are built as objects (JSX <line> would be SVG's)
  const [projX, projY, arc] = useMemo(() => {
    const seg = (color: string) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
      const l = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color, dashSize: size * 0.02, gapSize: size * 0.012, transparent: true, opacity: 0 }))
      l.visible = false
      return l
    }
    const ag = new THREE.BufferGeometry()
    ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(33 * 3), 3))
    const a = new THREE.Line(ag, new THREE.LineBasicMaterial({ color: '#e8eef6', transparent: true, opacity: 0 }))
    a.visible = false
    return [seg(MOTION_COLORS.componentX), seg(MOTION_COLORS.componentY), a]
  }, [size])
  const ident = useMemo(() => new THREE.Quaternion(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const o = useMemo(() => new THREE.Vector3(), [])
  const scale = display.length / Math.max(F.length(), 1e-9) // metres of arrow per newton, this scene's scale
  useFrame(() => {
    const pose = poses.bodies.get(force.body)
    if (!pose || !axes.current) return
    const p = (performance.now() - start) / 2600 // 0 … 1 over the sequence
    o.copy(pose.p).add(new THREE.Vector3(...force.offset))
    // 1. the axes turn from the world's to the frame's
    q.slerpQuaternions(ident, qFrame, ease(p / 0.3))
    axes.current.position.copy(o)
    axes.current.quaternion.copy(q)
    axes.current.visible = true
    const fx = F.dot(ex) * scale
    const fy = F.dot(ey) * scale
    const tipF = o.clone().addScaledVector(F, scale)
    const px = o.clone().addScaledVector(ex, fx)
    const py = o.clone().addScaledVector(ey, fy)
    // 2. dashed projections from the tip of the force onto each axis
    const showProj = clamp01((p - 0.3) / 0.25)
    for (const [line, to] of [
      [projX, px],
      [projY, py],
    ] as const) {
      const a = line.geometry.getAttribute('position') as THREE.BufferAttribute
      a.setXYZ(0, tipF.x, tipF.y, tipF.z)
      a.setXYZ(1, to.x, to.y, to.z)
      a.needsUpdate = true
      line.computeLineDistances()
      ;(line.material as THREE.LineDashedMaterial).opacity = 0.85 * showProj
      line.visible = showProj > 0
    }
    // 3. the components grow into place
    const grow = ease((p - 0.55) / 0.3)
    for (const [ref, axis, len] of [
      [compX, ex, fx],
      [compY, ey, fy],
    ] as const) {
      if (!ref.current) continue
      const d = axis.clone().multiplyScalar(Math.sign(len) || 1)
      layoutArrow(ref.current, o, d, Math.abs(len) * grow, size, false)
    }
    // 4. the values (from results) and the angle
    const showVals = clamp01((p - 0.85) / 0.15)
    lx.anchor.copy(px)
    ly.anchor.copy(py)
    lx.visible = ly.visible = la.visible = showVals > 0
    lx.alpha = ly.alpha = showVals
    la.alpha = showVals
    {
      // the angle between the force and the frame's -y axis (for gravity on a slope: θ)
      const from = ey.clone().multiplyScalar(-1)
      const to = F.clone().normalize()
      const ang = from.angleTo(to)
      const axis = new THREE.Vector3().crossVectors(from, to).normalize()
      const r = Math.abs(fy) * 0.45
      const a = arc.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i <= 32; i++) {
        const v = from.clone().applyAxisAngle(axis, (ang * i) / 32).multiplyScalar(r).add(o)
        a.setXYZ(i, v.x, v.y, v.z)
      }
      a.needsUpdate = true
      ;(arc.material as THREE.LineBasicMaterial).opacity = showVals
      arc.visible = showVals > 0 && ang > 1e-3
      la.anchor.copy(from.clone().applyAxisAngle(axis, ang / 2).multiplyScalar(r * 1.15).add(o))
    }
  })
  const axisLen = display.length * 0.9
  return (
    <group>
      <group ref={axes} visible={false}>
        {[0, 1].map((k) => (
          <mesh key={k} position={k === 0 ? [axisLen / 2, 0, 0] : [0, axisLen / 2, 0]} rotation={k === 0 ? [0, 0, -Math.PI / 2] : [0, 0, 0]}>
            <cylinderGeometry args={[ARROW.shaft * size * 0.45, ARROW.shaft * size * 0.45, axisLen, 8]} />
            <meshBasicMaterial color="#cfd8e3" transparent opacity={0.55} />
          </mesh>
        ))}
      </group>
      <primitive object={projX} />
      <primitive object={projY} />
      <group ref={compX}>
        <ArrowBody color={MOTION_COLORS.componentX} size={size} alpha={1} glow />
      </group>
      <group ref={compY}>
        <ArrowBody color={MOTION_COLORS.componentY} size={size} alpha={1} glow />
      </group>
      <primitive object={arc} />
    </group>
  )
}
