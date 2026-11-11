// The Dimensional Reveal: the force decomposition as a five-phase geometric construction.
// The weight never moves; the axes, plane, projections and components are drawn from the frame and
// the vector, and every number shown comes from the solver's results.

import { useFrame } from '@react-three/fiber'
import katex from 'katex'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Decomposition, ForceDisplay, ForceRecord, FrameModel, Quantity } from '../scene/SceneGraph'
import { smootherstep } from './blend'
import { DECOMPOSITION } from './config/grammar'
import { MOTION_COLORS } from './config/palettes'
import { ArrowBody, layoutArrow } from './forces'
import { useLabel } from './labels'
import type { Poses } from './view'

const phase = (p: number, [a, b]: number[]) => smootherstep((p - a) / (b - a))

function lineObject(color: string, dashed: boolean, n = 2) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
  const m = dashed
    ? new THREE.LineDashedMaterial({ color, dashSize: 0.03, gapSize: 0.02, transparent: true, opacity: 0, depthTest: false, toneMapped: false })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthTest: false, toneMapped: false })
  const l = n === 2 ? new THREE.LineSegments(g, m) : new THREE.Line(g, m)
  l.renderOrder = 11
  l.visible = false
  return l
}

function setLine(l: THREE.Line, pts: THREE.Vector3[], opacity: number) {
  const a = l.geometry.getAttribute('position') as THREE.BufferAttribute
  pts.forEach((p, i) => a.setXYZ(i, p.x, p.y, p.z))
  a.needsUpdate = true
  l.geometry.computeBoundingSphere()
  if ((l.material as THREE.LineDashedMaterial).isLineDashedMaterial) l.computeLineDistances()
  ;(l.material as THREE.LineBasicMaterial).opacity = opacity
  l.visible = opacity > 0.01
}

const fmt = (v: number) => {
  const a = Math.abs(v)
  return (a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2)).replace('-', '−')
}

export function DimensionalReveal({
  decomposition,
  force,
  display,
  frame,
  quantities,
  tex,
  poses,
  size,
  start,
}: {
  decomposition: Decomposition
  force: ForceRecord
  display: ForceDisplay
  frame: FrameModel
  quantities: Quantity[]
  tex: string
  poses: Poses
  size: number
  start: number
}) {
  const compX = useRef<THREE.Group>(null)
  const compY = useRef<THREE.Group>(null)
  const F = useMemo(() => new THREE.Vector3(...force.vector), [force.vector])
  const ex = useMemo(() => new THREE.Vector3(...frame.axes[0]), [frame])
  const ey = useMemo(() => new THREE.Vector3(...frame.axes[1]), [frame])
  const qFrame = useMemo(() => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, new THREE.Vector3(...frame.axes[2]))), [ex, ey, frame])
  const byId = useMemo(() => new Map(quantities.map((q) => [q.id, q])), [quantities])
  const value = (id?: string | null) => {
    const q = id ? byId.get(id) : undefined
    return q && q.value !== null ? `${fmt(q.value)} ${q.unit}` : ''
  }
  const cx = decomposition.components.find((c) => c.axis === 'x')
  const cy = decomposition.components.find((c) => c.axis === 'y')
  const lx = useLabel(`dec:x:${force.id}`, '', MOTION_COLORS.componentX, 'component')
  lx.html = cx ? `<span class="lv">${value(cx.result_id)}</span><span class="lc"><i>${cx.symbol}</i></span>` : ''
  const ly = useLabel(`dec:y:${force.id}`, '', MOTION_COLORS.componentY, 'component')
  ly.html = cy ? `<span class="lv">${value(cy.result_id)}</span><span class="lc"><i>${cy.symbol}</i></span>` : ''
  const la = useLabel(`dec:angle:${force.id}`, '', '#e8f1ff', 'note')
  la.html = decomposition.angle_symbol ? `${decomposition.angle_symbol} = ${value(decomposition.angle_result_id)}` : ''
  const lp = useLabel(`dec:panel:${force.id}`, '', '#e8f1ff', 'panel')
  lp.html = tex ? `<div class="pt">Splitting the weight</div>${katex.renderToString(tex, { throwOnError: false })}` : ''

  const objs = useMemo(() => {
    const axisMat = (c: string) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthTest: false, toneMapped: false })
    const cyl = (c: string) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.0028, size * 0.0028, 1, 8), axisMat(c))
      m.renderOrder = 11
      return m
    }
    const plane = new THREE.Mesh(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)).setIndex([0, 1, 2, 0, 2, 3]),
      new THREE.MeshBasicMaterial({ color: '#8fd6ff', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, depthTest: false }),
    )
    plane.renderOrder = 7
    return {
      worldX: cyl('#7f93b3'),
      worldY: cyl('#7f93b3'),
      frameX: cyl(MOTION_COLORS.componentX),
      frameY: cyl(MOTION_COLORS.componentY),
      plane,
      projX: lineObject(MOTION_COLORS.componentX, true),
      projY: lineObject(MOTION_COLORS.componentY, true),
      arc: lineObject('#e8f1ff', false, 33),
    }
  }, [size])

  const o = useMemo(() => new THREE.Vector3(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const ident = useMemo(() => new THREE.Quaternion(), [])
  const scale = display.length / Math.max(F.length(), 1e-9) // the scene's arrow scale: metres per newton
  const P = DECOMPOSITION.phases

  const placeAxis = (m: THREE.Mesh, origin: THREE.Vector3, dir: THREE.Vector3, len: number, opacity: number) => {
    m.position.copy(origin).addScaledVector(dir, len / 2)
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    m.scale.set(1, len, 1)
    ;(m.material as THREE.MeshBasicMaterial).opacity = opacity
    m.visible = opacity > 0.01
  }

  useFrame(() => {
    const pose = poses.bodies.get(force.body)
    if (!pose) return
    const p = (performance.now() - start) / (DECOMPOSITION.seconds * 1000)
    o.copy(pose.p).add(new THREE.Vector3(...force.offset))
    const L = display.length * 0.95
    // 1. Awaken: the world axes light up, the slope's frame turns into view
    const aw = phase(p, P.awaken)
    q.slerpQuaternions(ident, qFrame, aw)
    const fx = new THREE.Vector3(1, 0, 0).applyQuaternion(q)
    const fy = new THREE.Vector3(0, 1, 0).applyQuaternion(q)
    placeAxis(objs.worldX, o, new THREE.Vector3(1, 0, 0), L, 0.5 * aw * (1 - 0.6 * phase(p, P.separate)))
    placeAxis(objs.worldY, o, new THREE.Vector3(0, 1, 0), L, 0.5 * aw * (1 - 0.6 * phase(p, P.separate)))
    placeAxis(objs.frameX, o, fx, L, 0.9 * aw)
    placeAxis(objs.frameY, o, fy.clone().multiplyScalar(-1), L, 0.9 * aw) // the weight lies on the frame's −y side
    // geometry of the decomposition, at the scene's arrow scale
    const cX = F.dot(ex) * scale
    const cY = F.dot(ey) * scale
    const tipF = o.clone().addScaledVector(F, scale)
    const px = o.clone().addScaledVector(ex, cX)
    const py = o.clone().addScaledVector(ey, cY)
    // 2. Separate: a translucent projection plane spanned by the two components
    const sep = phase(p, P.separate)
    const pa = objs.plane.geometry.getAttribute('position') as THREE.BufferAttribute
    ;[o, px, tipF, py].forEach((v, i) => pa.setXYZ(i, v.x, v.y, v.z))
    pa.needsUpdate = true
    objs.plane.geometry.computeBoundingSphere()
    ;(objs.plane.material as THREE.MeshBasicMaterial).opacity = 0.1 * sep
    objs.plane.visible = sep > 0.01
    // 3. Construct: projection lines draw out from the tip of the weight
    const con = phase(p, P.construct)
    setLine(objs.projX, [tipF, tipF.clone().lerp(px, con)], 0.9 * Math.min(1, con * 3))
    setLine(objs.projY, [tipF, tipF.clone().lerp(py, con)], 0.9 * Math.min(1, con * 3))
    // 4. Emerge: the components grow from the same origin
    const em = phase(p, P.emerge)
    if (compX.current) layoutArrow(compX.current, o, ex.clone().multiplyScalar(Math.sign(cX) || 1), Math.abs(cX) * em, size, false)
    if (compY.current) layoutArrow(compY.current, o, ey.clone().multiplyScalar(Math.sign(cY) || 1), Math.abs(cY) * em, size, false)
    // 5. Resolve: values (from results), the angle and the equations
    const res = phase(p, P.resolve)
    lx.anchor.copy(px)
    ly.anchor.copy(py)
    lx.visible = ly.visible = la.visible = res > 0.01
    lx.alpha = ly.alpha = la.alpha = res
    lp.anchor.copy(o).add(new THREE.Vector3(size * 0.08, size * 0.12, 0))
    lp.visible = res > 0.01 && !!tex
    lp.alpha = res
    // the angle between the weight and the frame's −y axis: θ
    const from = ey.clone().multiplyScalar(-1)
    const to = F.clone().normalize()
    const ang = from.angleTo(to)
    const axis = new THREE.Vector3().crossVectors(from, to).normalize()
    const r = Math.abs(cY) * 0.42
    const pts = Array.from({ length: 33 }, (_, i) => from.clone().applyAxisAngle(axis, (ang * i) / 32).multiplyScalar(r).add(o))
    setLine(objs.arc, pts, res * (ang > 1e-3 ? 1 : 0))
    la.anchor.copy(from.clone().applyAxisAngle(axis, ang / 2).multiplyScalar(r * 1.2).add(o))
  })

  return (
    <group>
      <primitive object={objs.worldX} />
      <primitive object={objs.worldY} />
      <primitive object={objs.frameX} />
      <primitive object={objs.frameY} />
      <primitive object={objs.plane} />
      <primitive object={objs.projX} />
      <primitive object={objs.projY} />
      <primitive object={objs.arc} />
      <group ref={compX}>
        <ArrowBody color={MOTION_COLORS.componentX} size={size} alpha={1} glow flow={0.6} />
      </group>
      <group ref={compY}>
        <ArrowBody color={MOTION_COLORS.componentY} size={size} alpha={1} glow flow={0.6} />
      </group>
    </group>
  )
}
