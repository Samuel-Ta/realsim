// The 3D stage: renders a scene graph and its timeline. It reads physics, never computes it.

import { ContactShadows, Environment, Lightformer, PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useMemo, type ReactElement } from 'react'
import * as THREE from 'three'
import type { SceneGraph } from '../scene/SceneGraph'
import { stateAt } from '../scene/timeline'
import { CameraDirector, sceneSize } from './camera'
import type { Clock } from './clock'
import { ForceArrow, VectorDecomposition } from './forces'
import { createLabelRegistry, LabelContext, LabelLayer, LabelProjector, useLabel } from './labels'
import { Body, ContactGlow, Ground, Wedge } from './objects'
import { clamp01, createPoses, type CameraCommand, type Poses, type ViewState } from './view'
import { BACKGROUND, MOTION_COLORS, QUALITY, type QualityTier } from './visualConfig'

interface StageProps {
  scene: SceneGraph
  ghost: SceneGraph | null
  clock: Clock
  view: ViewState
  camera: CameraCommand | null
  cameraDriving: boolean
  onUserCamera: () => void
  quality: QualityTier
  onQuality: (q: QualityTier) => void
}

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2])

/** Advances the clock and writes every body's pose for this frame (runs before everything else). */
function TimelineDriver({ scene, ghost, clock, poses, ghostPoses }: { scene: SceneGraph; ghost: SceneGraph | null; clock: Clock; poses: Poses; ghostPoses: Poses }) {
  const write = (s: SceneGraph, into: Poses, t: number) => {
    if (!s.timeline) {
      into.regime = ''
      for (const o of s.physical.objects) {
        if (!o.dynamic) continue
        into.bodies.set(o.id, { p: v3(o.position), q: new THREE.Quaternion(o.orientation[1], o.orientation[2], o.orientation[3], o.orientation[0]) })
      }
      return
    }
    const st = stateAt(s.timeline, t)
    into.t = st.t
    into.regime = st.regime
    for (const [id, b] of Object.entries(st.bodies)) {
      const cur = into.bodies.get(id)
      const q = new THREE.Quaternion(b.q[1], b.q[2], b.q[3], b.q[0])
      if (cur) {
        cur.p.set(b.p[0], b.p[1], b.p[2])
        cur.q.copy(q)
      } else into.bodies.set(id, { p: v3(b.p), q })
    }
  }
  write(scene, poses, clock.t) // first frame, before any useFrame
  useFrame((_, dt) => {
    clock.advance(Math.min(dt, 0.1))
    write(scene, poses, clock.t)
    if (ghost) write(ghost, ghostPoses, clock.t)
  })
  return null
}

/** The path travelled so far glows; the rest of it is faint. */
function Trail({ scene, poses, size }: { scene: SceneGraph; poses: Poses; size: number }) {
  const { line, times } = useMemo(() => {
    const pts: number[] = []
    const ts: number[] = []
    for (const seg of scene.timeline?.segments ?? []) {
      for (const s of seg.samples) {
        const b = s.bodies.body
        if (!b) continue
        pts.push(b.p[0], b.p[1], b.p[2])
        ts.push(s.t)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3))
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: new THREE.Color(MOTION_COLORS.trail).multiplyScalar(2.2), transparent: true, opacity: 0.9, toneMapped: false }))
    return { line: l, times: ts }
  }, [scene])
  void size
  useFrame(() => {
    let n = 0
    while (n < times.length && times[n] <= poses.t + 1e-9) n++
    line.geometry.setDrawRange(0, n)
    line.visible = n > 1
  })
  return <primitive object={line} />
}

function EquationLabel({ id, text, anchor, alpha }: { id: string; text: string; anchor: THREE.Vector3; alpha: number }) {
  const label = useLabel(`eq:${id}`, text, '#e8eef6', 'equation')
  useFrame(() => {
    label.anchor.copy(anchor)
    label.visible = alpha > 0.01
    label.alpha = alpha
  })
  return null
}

function Content({ scene, ghost, view, poses, ghostPoses }: { scene: SceneGraph; ghost: SceneGraph | null; view: ViewState; poses: Poses; ghostPoses: Poses }) {
  const { size, centre } = sceneSize(scene)
  const diagram = clamp01(view.mode)
  const analytical = clamp01(view.mode - 1)
  const visById = new Map(scene.visual.objects.map((o) => [o.id, o]))
  const dispById = new Map(scene.visual.forces.map((d) => [d.force_id, d]))
  const contact = view.contact ? scene.physical.constraints.find((c) => c.id === view.contact) : null
  const contactBody = contact ? scene.physical.objects.find((o) => o.id === contact.bodies[0]) : null
  const contactPoint = useMemo(() => new THREE.Vector3(), [])
  const decomposition = view.decompose ? scene.educational.decompositions.find((d) => d.force === view.decompose!.force) : undefined
  const eqAnchor = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    if (contact?.point && contactBody) {
      const now = poses.bodies.get(contactBody.id)
      contactPoint.copy(v3(contact.point))
      if (now) contactPoint.add(now.p.clone().sub(v3(contactBody.position)))
    }
    const b = poses.bodies.get('body')
    if (b) eqAnchor.copy(b.p).add(new THREE.Vector3(0, size * 0.28, 0))
    else eqAnchor.copy(centre)
  })
  const focusIsObject = view.focus && scene.physical.objects.some((o) => o.id === view.focus)
  return (
    <>
      {scene.physical.objects.map((o) => {
        if (o.type === 'ground') return <Ground key={o.id} obj={o} />
        if (o.type === 'incline') return <Wedge key={o.id} obj={o} vis={visById.get(o.id)} opacity={1 - 0.25 * diagram} />
        if (o.dynamic) {
          const dim = focusIsObject && view.focus !== o.id ? 0.6 : 1
          return <Body key={o.id} obj={o} vis={visById.get(o.id)} poses={poses} opacity={(1 - 0.55 * diagram) * dim} highlight={view.focus === o.id} />
        }
        return null
      })}
      {ghost && view.ghost && ghost.physical.objects.filter((o) => o.dynamic).map((o) => <Body key={`ghost-${o.id}`} obj={o} poses={ghostPoses} opacity={0.3} ghost />)}
      {ghost && view.ghost && ghost.physical.objects.filter((o) => o.type === 'incline').map((o) => <Wedge key={`ghost-${o.id}`} obj={o} opacity={0.1} ghost />)}
      {scene.timeline && <Trail scene={scene} poses={poses} size={size} />}
      {scene.physical.forces.map((f) => {
        const d = dispById.get(f.id)
        if (!d) return null
        const revealed = view.revealed[f.id]
        const base = revealed !== undefined ? 1 : view.allForces ? diagram : 0
        const focusedForce = view.focus && scene.physical.forces.some((x) => x.id === view.focus)
        const alpha = base * (focusedForce && view.focus !== f.id ? 0.45 : 1)
        const glow = view.focus === f.id || view.decompose?.force === f.id
        return <ForceArrow key={f.id} force={f} display={d} poses={poses} size={size} revealedAt={revealed ?? null} alpha={alpha} glow={glow} />
      })}
      {view.decompose && decomposition && (() => {
        const f = scene.physical.forces.find((x) => x.id === view.decompose!.force)
        const fr = scene.frames.find((x) => x.id === view.decompose!.frame)
        const d = dispById.get(view.decompose!.force)
        if (!f || !fr || !d) return null
        return (
          <VectorDecomposition
            key={`${view.decompose.force}-${view.decompose.start}`}
            decomposition={decomposition}
            force={f}
            display={d}
            frame={fr}
            results={[...scene.educational.results, ...scene.educational.inputs]}
            poses={poses}
            size={size}
            start={view.decompose.start}
          />
        )
      })()}
      {contact && contact.normal && <ContactGlow point={contactPoint} normal={v3(contact.normal)} size={size * 0.12} strength={1} />}
      {scene.educational.steps
        .filter((s) => s.substituted && (view.equations.includes(s.id) || analytical > 0))
        .slice(-3)
        .map((s) => (
          <EquationLabel key={s.id} id={s.id} text={s.substituted} anchor={eqAnchor} alpha={analytical} />
        ))}
    </>
  )
}

function Lighting({ size, centre, quality }: { size: number; centre: THREE.Vector3; quality: QualityTier }) {
  const q = QUALITY[quality]
  const s = size
  return (
    <>
      <ambientLight intensity={0.25} />
      <hemisphereLight args={['#b8c6dc', '#1a1f27', 0.35]} />
      <KeyLight position={[centre.x - 0.8 * s, centre.y + 1.5 * s, centre.z + 1.1 * s]} target={centre} mapSize={q.shadowMapSize} />
      <directionalLight position={[centre.x + 1.2 * s, centre.y + 0.4 * s, centre.z + 0.8 * s]} intensity={0.55} color="#dfe8ff" />
      <directionalLight position={[centre.x, centre.y + 0.6 * s, centre.z - 1.4 * s]} intensity={1.3} color="#9cc0ff" />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={1.1} position={[0, 5, -2]} scale={[10, 2, 1]} />
        <Lightformer form="rect" intensity={0.6} position={[-5, 2, 1]} rotation-y={Math.PI / 2} scale={[8, 1.5, 1]} />
        <Lightformer form="rect" intensity={0.4} position={[5, 1, 2]} rotation-y={-Math.PI / 2} scale={[8, 1, 1]} color="#cfe0ff" />
        <Lightformer form="ring" intensity={0.3} position={[0, 3, 6]} scale={3} />
      </Environment>
    </>
  )
}

/** The key light, aimed at the scene's centre (a directional light points at its target). */
function KeyLight({ position, target, mapSize }: { position: [number, number, number]; target: THREE.Vector3; mapSize: number }) {
  const light = useMemo(() => {
    const l = new THREE.DirectionalLight('#ffffff', 2.1)
    l.castShadow = true
    l.shadow.bias = -0.0004
    l.shadow.radius = 6
    l.shadow.blurSamples = 12
    l.shadow.mapSize.set(mapSize, mapSize)
    return l
  }, [mapSize])
  const size = Math.max(Math.abs(position[1] - target.y), 1)
  light.position.set(...position)
  light.target.position.copy(target)
  const cam = light.shadow.camera
  cam.left = -size
  cam.right = size
  cam.top = size
  cam.bottom = -size
  cam.far = size * 6
  cam.updateProjectionMatrix()
  return (
    <>
      <primitive object={light} />
      <primitive object={light.target} />
    </>
  )
}

function Effects({ quality, size }: { quality: QualityTier; size: number }) {
  const q = QUALITY[quality]
  const fx: ReactElement[] = []
  // No screen-space AO: the N8AO pass in @react-three/postprocessing 3.2.2 breaks on three r187's
  // render targets. Soft shadows and contact shadows ground the objects instead.
  void size
  if (q.bloom > 0) fx.push(<Bloom key="bloom" mipmapBlur luminanceThreshold={1.8} luminanceSmoothing={0.1} intensity={q.bloom} />)
  fx.push(<Vignette key="vig" offset={0.28} darkness={0.5} />)
  fx.push(<ToneMapping key="tm" mode={ToneMappingMode.ACES_FILMIC} />)
  // rebuilt from scratch when the tier changes: effects mustn't be reconfigured mid-flight
  return (
    <EffectComposer key={quality} multisampling={quality === 'high' ? 4 : 0}>
      {fx}
    </EffectComposer>
  )
}

const TIERS: QualityTier[] = ['low', 'medium', 'high']

export function Stage({ scene, ghost, clock, view, camera, cameraDriving, onUserCamera, quality, onQuality }: StageProps) {
  const registry = useMemo(() => createLabelRegistry(), [])
  const poses = useMemo(() => createPoses(), [])
  const ghostPoses = useMemo(() => createPoses(), [])
  const { size, centre } = sceneSize(scene)
  const q = QUALITY[quality]
  return (
    <div className="stage3d">
      <Canvas shadows={q.softShadows ? 'variance' : true} dpr={q.dpr} camera={{ fov: 35, near: 0.01, far: 500, position: [centre.x, centre.y + size, centre.z + 3 * size] }} gl={{ antialias: true }}>
        <LabelContext.Provider value={registry}>
          <PerformanceMonitor
            onDecline={() => onQuality(TIERS[Math.max(1, TIERS.indexOf(quality) - 1)])} // never below medium on its own
            flipflops={2}
          />
          <color attach="background" args={[BACKGROUND]} />
          <fog attach="fog" args={[BACKGROUND, size * 2.5, size * 7]} />
          <TimelineDriver scene={scene} ghost={ghost} clock={clock} poses={poses} ghostPoses={ghostPoses} />
          <Lighting size={size} centre={centre} quality={quality} />
          {quality !== 'low' ? (
            <ContactShadows position={[centre.x, 0.002, 0]} scale={size * 3} blur={2.6} opacity={0.55} far={size} resolution={quality === 'high' ? 1024 : 512} frames={Infinity} />
          ) : (
            <ContactShadows position={[centre.x, 0.002, 0]} scale={size * 3} blur={3} opacity={0.45} far={size} resolution={256} frames={1} />
          )}
          <Content scene={scene} ghost={ghost} view={view} poses={poses} ghostPoses={ghostPoses} />
          <CameraDirector scene={scene} poses={poses} command={camera} driving={cameraDriving} onUserTookOver={onUserCamera} />
          <LabelProjector />
          <Effects quality={quality} size={size} />
        </LabelContext.Provider>
      </Canvas>
      <LabelLayer registry={registry} />
      <div className="stage-scale" aria-label="Arrow scale">
        Arrows: 1 m drawn = {scene.visual.newtons_per_metre.toFixed(scene.visual.newtons_per_metre < 10 ? 1 : 0)} N
      </div>
    </div>
  )
}
