// Spatial annotations, in three classes:
//   A. physical: what the problem stated, attached to objects (mass, the angle θ as a real arc, the slope's length);
//   B. dynamic: forces and components (drawn by forces.tsx and decomposition.tsx);
//   C. analytical: glass equation panels, typeset from the worked solution.
// Every number is an input or a result from the scene graph.

import { useFrame } from '@react-three/fiber'
import katex from 'katex'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { SceneGraph, Step } from '../scene/SceneGraph'
import { useLabel } from './labels'
import type { Poses, ViewState } from './view'

const tex = (s: string) => (s ? katex.renderToString(s, { throwOnError: false }) : '')
const num = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(Number(v.toPrecision(4))))

function arcLine(color: string) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(48 * 3), 3))
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }))
  l.renderOrder = 6
  return l
}

export function PhysicalAnnotations({ scene, poses, size, alpha }: { scene: SceneGraph; poses: Poses; size: number; alpha: number }) {
  const inputs = useMemo(() => new Map(scene.educational.inputs.map((q) => [q.id, q])), [scene])
  const slope = scene.physical.objects.find((o) => o.type === 'incline')
  const mass = useLabel('ann:mass', '', '#dfe9f7', 'physical')
  mass.html = `<span class="lv">${num(inputs.get('mass_kg')?.value)} kg</span><span class="lc">MASS</span>`
  const ang = useLabel('ann:angle', '', '#dfe9f7', 'physical')
  ang.html = `<span class="lv">θ = ${num(inputs.get('angle_deg')?.value)}°</span><span class="lc">SLOPE ANGLE</span>`
  const len = useLabel('ann:length', '', '#dfe9f7', 'physical')
  len.html = `<span class="lv">L = ${num(inputs.get('slope_length_m')?.value)} m</span><span class="lc">SLOPE LENGTH</span>`
  const lines = useMemo(() => ({ arc: arcLine('#cfe2ff'), dim: arcLine('#cfe2ff') }), [])

  const geo = useMemo(() => {
    if (!slope) return null
    const th = (slope.dimensions.angle_deg * Math.PI) / 180
    const run = slope.dimensions.run
    const H = slope.dimensions.height
    const z = slope.dimensions.depth / 2 + size * 0.004 // on the front face
    const foot = new THREE.Vector3(run, 0, z)
    const back = new THREE.Vector3(-1, 0, 0)
    const up = new THREE.Vector3(-Math.cos(th), Math.sin(th), 0)
    const r = size * 0.16
    const arc: THREE.Vector3[] = []
    for (let i = 0; i < 24; i++) arc.push(foot.clone().add(back.clone().lerp(up, i / 23).normalize().multiplyScalar(r)))
    const normal = new THREE.Vector3(Math.sin(th), Math.cos(th), 0)
    const off = normal.clone().multiplyScalar(size * 0.075)
    const a = new THREE.Vector3(0, H, z).add(off)
    const b = new THREE.Vector3(run, 0, z).add(off)
    const tick = normal.clone().multiplyScalar(size * 0.025)
    const dim = [a.clone().sub(tick), a.clone().add(tick), a, b, b.clone().add(tick), b.clone().sub(tick)]
    return { arc, dim, arcMid: foot.clone().add(back.clone().lerp(up, 0.5).normalize().multiplyScalar(r * 1.35)), dimMid: a.clone().lerp(b, 0.5).add(off) }
  }, [slope, size])

  useFrame(() => {
    const body = poses.bodies.get('body')
    if (body) mass.anchor.copy(body.p).add(new THREE.Vector3(-size * 0.05, size * 0.09, 0))
    mass.visible = !!body && alpha > 0.02
    mass.alpha = alpha
    if (!geo) return
    const write = (l: THREE.Line, pts: THREE.Vector3[]) => {
      const at = l.geometry.getAttribute('position') as THREE.BufferAttribute
      pts.forEach((p, i) => at.setXYZ(i, p.x, p.y, p.z))
      l.geometry.setDrawRange(0, pts.length)
      at.needsUpdate = true
      l.geometry.computeBoundingSphere()
      ;(l.material as THREE.LineBasicMaterial).opacity = 0.75 * alpha
      l.visible = alpha > 0.02
    }
    write(lines.arc, geo.arc)
    write(lines.dim, geo.dim)
    ang.anchor.copy(geo.arcMid)
    len.anchor.copy(geo.dimMid)
    ang.visible = len.visible = alpha > 0.02
    ang.alpha = len.alpha = alpha
  })
  return (
    <>
      <primitive object={lines.arc} />
      <primitive object={lines.dim} />
    </>
  )
}

function Panel({ step, anchor, alpha, primary }: { step: Step; anchor: THREE.Vector3; alpha: number; primary: boolean }) {
  const label = useLabel(`panel:${step.id}`, step.substituted, '#e8f1ff', 'panel')
  label.html = useMemo(
    () => `<div class="pt">${step.title}</div>${tex(step.equation_tex)}${step.substituted_tex ? `<div class="ps">${tex(step.substituted_tex)}</div>` : ''}`,
    [step],
  )
  useFrame(() => {
    label.anchor.copy(anchor)
    label.visible = alpha > 0.02
    label.alpha = alpha * (primary ? 1 : 0.85)
  })
  return null
}

const ANALYTICAL_STEPS = ['friction', 'grip', 'newton', 'rolling', 'slipping']

/** Glass panels: the lesson's current equation in any mode; the key equations in analytical mode. */
export function EquationPanels({ scene, view, poses, size, analytical }: { scene: SceneGraph; view: ViewState; poses: Poses; size: number; analytical: number }) {
  const steps = scene.educational.steps.filter((s) => s.equation_tex)
  const current = view.equations.length ? steps.find((s) => s.id === view.equations.at(-1)) : undefined
  const extra = analytical > 0.02 ? steps.filter((s) => ANALYTICAL_STEPS.includes(s.id) && s.id !== current?.id).slice(0, 2) : []
  const anchors = useMemo(() => [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], [])
  useFrame(() => {
    const b = poses.bodies.get('body')
    const base = b ? b.p : new THREE.Vector3()
    anchors[0].copy(base).add(new THREE.Vector3(size * 0.06, size * 0.16, 0))
    anchors[1].copy(base).add(new THREE.Vector3(size * 0.1, -size * 0.02, 0))
    anchors[2].copy(base).add(new THREE.Vector3(size * 0.12, -size * 0.14, 0))
  })
  return (
    <>
      {current && <Panel key={`c-${current.id}`} step={current} anchor={anchors[0]} alpha={1} primary />}
      {extra.map((s, i) => (
        <Panel key={s.id} step={s} anchor={anchors[i + 1]} alpha={analytical} primary={false} />
      ))}
    </>
  )
}
