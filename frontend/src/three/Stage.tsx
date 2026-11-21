// The 3D stage, "Living Physics": renders a scene graph and its timeline. It reads physics, never
// computes it. Three rendering systems are composed here: the physical scene, the explanatory
// visualization, and the screen-space HUD (labels and panels).

import { ContactShadows, PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, ChromaticAberration, DepthOfField, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import * as THREE from 'three'
import type { SceneGraph } from '../scene/SceneGraph'
import { stateAt } from '../scene/timeline'
import { EquationPanels, PhysicalAnnotations, SceneAnnotations } from './annotations'
import { computeBlend, type ViewBlend } from './blend'
import { LunaTutor } from './luna'
import { CameraDirector, sceneSize, type EventCue } from './camera'
import type { Clock } from './clock'
import { DimensionalReveal } from './decomposition'
import { DeskRoom, ROOM_BACKGROUND, StudioReflections } from '../shorts/studio'
import { FloatingAxes } from './environment'
import { ForceRibbon } from './forces'
import { createLabelRegistry, LabelContext, LabelLayer, LabelProjector } from './labels'
import { AccelerationWake, ContactActivity, DissipationParticles, EventGhosts, VelocityTrail } from './motion'
import { Body, Tube, Wedge } from './objects'
import { antialias, occlusion } from './postfx'
import { createPoses, type CameraCommand, type Poses, type ViewState } from './view'
import { CAMERA, CAMERA_CUES, ENVIRONMENTS, MODES, MOTION, POST, QUALITY, type QualityTier, type VisualMode } from './visualConfig'

/** How much of the canvas the floating interface covers (px), so the scene is framed in what's left. */
export interface StageInset {
  left: number
  right: number
  top: number
  bottom: number
}

interface StageProps {
  scene: SceneGraph
  ghost: SceneGraph | null
  clock: Clock
  view: ViewState
  mode: VisualMode
  camera: CameraCommand | null
  cameraDriving: boolean
  onUserCamera: () => void
  quality: QualityTier
  onQuality: (q: QualityTier) => void
  inset?: StageInset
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
    into.forces = st.forces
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

/** A dark backboard behind a drop, like a lab's measuring board, so falling bodies stand out (falling explainer look). */
function Backboard({ scene }: { scene: SceneGraph }) {
  const [lo, hi] = scene.visual.bounds
  const w = hi[0] - lo[0]
  const h = hi[1] - lo[1]
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#23262b', roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5 }), [])
  return (
    <mesh position={[(lo[0] + hi[0]) / 2, lo[1] + h / 2, lo[2] - Math.max(0.3, w * 0.04)]} material={mat} receiveShadow>
      <boxGeometry args={[w * 1.08, h * 1.04, Math.max(0.05, w * 0.01)]} />
    </mesh>
  )
}

interface ContentProps {
  scene: SceneGraph
  ghost: SceneGraph | null
  view: ViewState
  blend: ViewBlend
  mode: VisualMode
  poses: Poses
  ghostPoses: Poses
  quality: QualityTier
  onEvent: (type: string, time: number) => void
}

function Content({ scene, ghost, view, blend, mode, poses, ghostPoses, quality, onEvent }: ContentProps) {
  const { detail: size } = sceneSize(scene) // what's drawn on the bodies is sized to them, not to the scene box
  const q = QUALITY[quality]
  const preset = MODES[mode]
  const em = preset.emphasis
  const envId = preset.environment
  const look = { envId, quality: q, blend, wireframe: em.wireframe, scanAt: view.scanAt }
  const visById = new Map(scene.visual.objects.map((o) => [o.id, o]))
  const dispById = new Map(scene.visual.forces.map((d) => [d.force_id, d]))
  const decomposition = view.decompose ? scene.educational.decompositions.find((d) => d.force === view.decompose!.force) : undefined
  const focusIsObject = !!view.focus && scene.physical.objects.some((o) => o.id === view.focus)
  const focusIsForce = !!view.focus && scene.physical.forces.some((x) => x.id === view.focus)
  const movers = scene.physical.objects.filter((o) => o.dynamic)
  const multi = movers.length > 1
  const slope = scene.physical.objects.some((o) => o.type === 'incline')
  const tube = scene.physical.objects.some((o) => o.type === 'tube')
  const moving = !!scene.timeline && scene.timeline.segments.some((s) => s.regime !== 'holds')
  const axesStep = scene.educational.steps.find((s) => s.id === 'axes')
  return (
    <>
      {tube && <Backboard scene={scene} />}
      {scene.physical.objects.map((o) => {
        if (o.type === 'incline') return <Wedge key={o.id} obj={o} vis={visById.get(o.id)} look={look} />
        if (o.type === 'tube') return <Tube key={o.id} obj={o} look={look} />
        if (o.dynamic) return <Body key={o.id} obj={o} vis={visById.get(o.id)} poses={poses} look={look} highlight={view.focus === o.id} dim={focusIsObject && view.focus !== o.id ? 0.6 : 1} />
        return null
      })}
      {ghost && view.ghost && ghost.physical.objects.filter((o) => o.dynamic).map((o) => <Body key={`ghost-${o.id}`} obj={o} poses={ghostPoses} look={look} ghost />)}
      {ghost && view.ghost && ghost.physical.objects.filter((o) => o.type === 'incline').map((o) => <Wedge key={`ghost-${o.id}`} obj={o} look={look} ghost />)}

      {moving &&
        movers.map((b, i) => (
          <group key={`motion-${b.id}`}>
            <VelocityTrail scene={scene} bodyId={b.id} poses={poses} size={size} emphasis={em.trails} quality={q} />
            <AccelerationWake scene={scene} bodyId={b.id} poses={poses} size={size} emphasis={em.trails} />
            <EventGhosts scene={scene} poses={poses} body={b} onEvent={onEvent} announce={i === 0} multi={multi} />
          </group>
        ))}
      <ContactActivity scene={scene} poses={poses} size={size} emphasis={em.contact * (view.contact ? 1.6 : Math.max(0.35, blend.forceVisibility))} quality={q} />
      {moving && em.particles > 0 && <DissipationParticles scene={scene} poses={poses} size={size} emphasis={em.particles} quality={q} />}

      {scene.physical.forces.map((f) => {
        const d = dispById.get(f.id)
        if (!d) return null
        const revealed = view.revealed[f.id]
        const base = revealed !== undefined ? 1 : view.allForces ? blend.forceVisibility : 0
        const alpha = Math.min(1, base * em.forces) * (focusIsForce && view.focus !== f.id ? 0.45 : 1)
        const glow = view.focus === f.id || view.decompose?.force === f.id
        return (
          <ForceRibbon key={f.id} force={f} display={d} poses={poses} size={size} revealedAt={revealed ?? null} alpha={alpha} glow={glow} depthTest={blend.depthAwareForces && revealed === undefined} />
        )
      })}
      {view.decompose && decomposition && (() => {
        const f = scene.physical.forces.find((x) => x.id === view.decompose!.force)
        const fr = scene.frames.find((x) => x.id === view.decompose!.frame)
        const d = dispById.get(view.decompose!.force)
        if (!f || !fr || !d) return null
        return (
          <DimensionalReveal
            key={`${view.decompose.force}-${view.decompose.start}`}
            decomposition={decomposition}
            force={f}
            display={d}
            frame={fr}
            quantities={[...scene.educational.results, ...scene.educational.inputs]}
            tex={axesStep?.equation_tex ?? ''}
            poses={poses}
            size={size}
            start={view.decompose.start}
          />
        )
      })()}
      {slope && <PhysicalAnnotations scene={scene} poses={poses} size={size} alpha={0.55 + 0.45 * blend.labelVisibility} />}
      <SceneAnnotations scene={scene} poses={poses} size={size} alpha={0.55 + 0.45 * blend.labelVisibility} />
      <EquationPanels scene={scene} view={view} poses={poses} size={size} analytical={blend.equationVisibility} />
      <LunaTutor scene={scene} poses={poses} buddy={view.buddy} size={size} />
      {ENVIRONMENTS[envId].axes && <FloatingAxes size={size} alpha={0.4 + 0.6 * blend.gridVisibility} />}
    </>
  )
}

function Effects({ quality, size, dof, focus, chroma }: { quality: QualityTier; size: number; dof: boolean; focus: THREE.Vector3; chroma: { start: number } }) {
  const q = QUALITY[quality]
  const offset = useMemo(() => new THREE.Vector2(0, 0), [])
  useFrame(() => {
    const u = (performance.now() - chroma.start) / (POST.chromatic.seconds * 1000)
    const k = u >= 0 && u <= 1 ? Math.sin(Math.PI * u) : 0
    offset.set(POST.chromatic.offset * k, POST.chromatic.offset * k * 0.6)
  })
  const fx: ReactElement[] = [...occlusion(q, size)]
  if (dof && q.depthOfField) fx.push(<DepthOfField key="dof" target={focus} worldFocusRange={size * 0.9} bokehScale={POST.dof.bokehScale} />)
  if (q.bloom > 0) fx.push(<Bloom key="bloom" mipmapBlur luminanceThreshold={POST.bloomThreshold} luminanceSmoothing={POST.bloomSmoothing} intensity={q.bloom} />)
  if (q.chromaticAberration) fx.push(<ChromaticAberration key="ca" offset={offset} blendFunction={BlendFunction.NORMAL} radialModulation={false} modulationOffset={0} />)
  fx.push(<Vignette key="vig" offset={POST.vignette.offset} darkness={POST.vignette.darkness} />)
  fx.push(<ToneMapping key="tm" mode={ToneMappingMode.ACES_FILMIC} />)
  fx.push(...antialias(q))
  // rebuilt from scratch when the setup changes: effects mustn't be reconfigured mid-flight
  return (
    <EffectComposer key={`${quality}-${dof}`} multisampling={q.multisampling}>
      {fx}
    </EffectComposer>
  )
}

const TIERS: QualityTier[] = ['low', 'medium', 'high']

/**
 * Centres the projection on the free part of the canvas (between the panels, above the dock): the
 * picture shifts, the camera and the physics don't. Presentation only.
 */
function ViewInset({ inset }: { inset: StageInset }) {
  const { camera, size } = useThree()
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const dx = (inset.left - inset.right) / 2
    const dy = (inset.top - inset.bottom) / 2
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) cam.clearViewOffset()
    else cam.setViewOffset(size.width, size.height, -dx, -dy, size.width, size.height)
    cam.updateProjectionMatrix()
  }, [camera, size.width, size.height, inset.left, inset.right, inset.top, inset.bottom])
  return null
}

/** How far to pull every view back so the scene fits the free area (1 when nothing covers the canvas). */
function frameScaleFor(inset: StageInset | undefined) {
  if (!inset || typeof window === 'undefined') return 1
  const w = window.innerWidth
  const h = window.innerHeight
  const fx = w / Math.max(w - inset.left - inset.right, w * 0.35)
  const fy = h / Math.max(h - inset.top - inset.bottom, h * 0.35)
  return Math.min(2.2, Math.max(1, Math.max(fx, fy) * 0.82))
}

export function Stage({ scene, ghost, clock, view, mode, camera, cameraDriving, onUserCamera, quality, onQuality, inset }: StageProps) {
  const registry = useMemo(() => createLabelRegistry(), [])
  const poses = useMemo(() => createPoses(), [])
  const ghostPoses = useMemo(() => createPoses(), [])
  const focus = useMemo(() => new THREE.Vector3(), [])
  const chroma = useRef({ start: -1e9 })
  const [cue, setCue] = useState<EventCue | null>(null)
  const { size, centre } = sceneSize(scene)
  const q = QUALITY[quality]
  const preset = MODES[mode]
  const blend = computeBlend(view.mode, preset.blendBias)

  // physics moments: playback (never the physics) slows smoothly around important events
  useEffect(() => {
    const tl = scene.timeline
    const times = (tl?.events ?? []).filter((e) => CAMERA_CUES[e.type]?.moment).map((e) => e.time)
    clock.rate =
      preset.cinematic && times.length
        ? (t: number) => {
            let k = 1
            for (const te of times) {
              const d = Math.abs(t - te) / MOTION.momentSpan
              if (d < 1) k = Math.min(k, MOTION.momentSlow + (1 - MOTION.momentSlow) * d * d * (3 - 2 * d))
            }
            return k
          }
        : null
    return () => {
      clock.rate = null
    }
  }, [scene, clock, preset.cinematic])

  const onEvent = useCallback(
    (type: string) => {
      chroma.current.start = performance.now()
      setCue((c) => ({ type, nonce: (c?.nonce ?? 0) + 1 }))
    },
    [],
  )
  const dof = preset.cinematic && blend.analyticalGeometry < 0.5

  return (
    <div className="stage3d" data-mode={mode}>
      <Canvas
        shadows={q.softShadows ? 'variance' : true}
        dpr={q.dpr}
        camera={{ fov: CAMERA.fov, near: 0.01, far: size * 80, position: [centre.x, centre.y + size, centre.z + 3 * size] }}
        gl={{ antialias: true }}
      >
        <LabelContext.Provider value={registry}>
          <PerformanceMonitor onDecline={() => onQuality(TIERS[Math.max(1, TIERS.indexOf(quality) - 1)])} flipflops={2} />
          {/* the warm desk-and-window room the explainers are filmed in, scaled to this lab */}
          <color attach="background" args={[ROOM_BACKGROUND]} />
          <TimelineDriver scene={scene} ghost={ghost} clock={clock} poses={poses} ghostPoses={ghostPoses} />
          <StudioReflections />
          <DeskRoom scale={size / 40} at={[centre.x, 0, centre.z]} extent={size * 1.5} />
          <ContactShadows
            position={[centre.x, 0.003, 0]}
            scale={size * 3}
            blur={2.6}
            opacity={0.6 * blend.shadowIntensity}
            far={size}
            resolution={quality === 'high' ? 1024 : 512}
            frames={quality === 'low' ? 1 : Infinity}
          />
          <Content scene={scene} ghost={ghost} view={view} blend={blend} mode={mode} poses={poses} ghostPoses={ghostPoses} quality={quality} onEvent={onEvent} />
          <CameraDirector
            scene={scene}
            poses={poses}
            command={camera}
            driving={cameraDriving}
            onUserTookOver={onUserCamera}
            cinematic={preset.cinematic}
            clock={clock}
            decomposeStart={view.decompose?.start ?? null}
            cue={cue}
            focus={focus}
            frameScale={frameScaleFor(inset)}
          />
          {inset && <ViewInset inset={inset} />}
          <LabelProjector />
          <Effects quality={quality} size={size} dof={dof} focus={focus} chroma={chroma.current} />
        </LabelContext.Provider>
      </Canvas>
      <LabelLayer registry={registry} />
      <div className="stage-scale" aria-label="Arrow scale">
        Arrows: 1 m drawn = {scene.visual.newtons_per_metre.toFixed(scene.visual.newtons_per_metre < 10 ? 1 : 0)} N
      </div>
    </div>
  )
}
