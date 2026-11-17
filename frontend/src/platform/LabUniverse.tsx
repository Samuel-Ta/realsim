// The homepage's lab universe: every engine's lab standing in one dark gallery world, running live.
// Scroll flies the camera from station to station; Luna floats beside the viewer as a guide.
// Presentation only: each station draws its engine's own figure; nothing here computes physics.

import { Grid, MeshReflectorMaterial, PerformanceMonitor } from '@react-three/drei'
import { Canvas, createPortal, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import * as THREE from 'three'
import { LightingRig, SkyDome } from '../three/environment'
import { createLabelRegistry, LabelContext } from '../three/labels'
import { LunaModel, type LunaPose } from '../three/luna'
import { antialias, occlusion } from '../three/postfx'
import { ENVIRONMENTS, POST, QUALITY, type QualitySettings, type QualityTier } from '../three/visualConfig'
import { FigureContent, figureFrame } from './Figure3D'
import type { Figure } from './figure'

export interface Station {
  name: string
  figure: Figure | null
}

export const STATION_GAP = 17
const ENV = ENVIRONMENTS.observatory

interface Shot {
  anchor: THREE.Vector3 // where the station stands
  offset: THREE.Vector3 // how its figure is shifted so its centre sits over the anchor
  target: THREE.Vector3 // what the camera looks at
  eye: THREE.Vector3 // where the camera stands
  size: number
}

function shots(stations: Station[], aspect: number): Shot[] {
  const k = Math.min(1.9, Math.max(1, (1.55 / aspect) ** 0.65))
  return stations.map((st, i) => {
    const anchor = new THREE.Vector3(i * STATION_GAP, 0, 0)
    if (!st.figure) {
      const target = anchor.clone().add(new THREE.Vector3(0, 1.2, 0))
      return { anchor, offset: anchor.clone(), target, eye: target.clone().add(new THREE.Vector3(1.2, 1, 6).multiplyScalar(k)), size: 4 }
    }
    const { centre, size, layout } = figureFrame(st.figure)
    const offset = new THREE.Vector3(anchor.x - centre.x, 0, anchor.z - centre.z)
    const target = new THREE.Vector3(anchor.x, centre.y, anchor.z)
    const [vx, vy, vz] = layout.view
    const eye = target.clone().add(new THREE.Vector3(vx, vy, vz).multiplyScalar(size * 1.05 * k))
    return { anchor, offset, target, eye, size }
  })
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Flies between the stations' shots: a smooth ease, and a lift and pull-back between them. */
function JourneyCamera({ list, progress, onNear }: { list: Shot[]; progress: { current: number }; onNear: (i: number) => void }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const view = useThree((s) => s.size)
  const eye = useMemo(() => new THREE.Vector3(), [])
  const look = useMemo(() => new THREE.Vector3(), [])
  const lookNow = useRef<THREE.Vector3 | null>(null)
  const near = useRef(-1)
  useEffect(() => {
    // wide screens: the subject sits right of the captions (a framing shift, not a camera move)
    if (view.width / view.height > 1.25) camera.setViewOffset(view.width, view.height, -view.width * 0.14, 0, view.width, view.height)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
  }, [camera, view.width, view.height])
  useFrame(({ clock }, dt) => {
    if (!list.length) return
    const u = Math.min(Math.max(progress.current, 0), list.length - 1)
    const i = Math.min(Math.floor(u), list.length - 2 < 0 ? 0 : list.length - 2)
    const f = list.length > 1 ? ease(u - i) : 0
    const a = list[i]
    const b = list[Math.min(i + 1, list.length - 1)]
    const arc = Math.sin(Math.PI * f)
    eye.lerpVectors(a.eye, b.eye, f).add(new THREE.Vector3(0, arc * 1.6, arc * 3.2))
    look.lerpVectors(a.target, b.target, f)
    const t = clock.elapsedTime
    eye.x += Math.sin(t * 0.21) * 0.25
    eye.y += Math.sin(t * 0.17) * 0.12
    const k = 1 - Math.exp(-dt * 5)
    camera.position.lerp(eye, k)
    if (!lookNow.current) lookNow.current = look.clone()
    lookNow.current.lerp(look, k)
    camera.lookAt(lookNow.current)
    const n = Math.round(u)
    if (n !== near.current) {
      near.current = n
      onNear(n)
    }
  })
  return null
}

/** Luna rides along in the corner of the view, as a guide (a portal into the camera). */
function GuideLuna({ speaking }: { speaking: boolean }) {
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height))
  const pose = useRef<LunaPose>({ speaking: false, pointing: false }).current
  const g = useRef<THREE.Group>(null)
  useEffect(() => {
    scene.add(camera)
    return () => {
      scene.remove(camera)
    }
  }, [scene, camera])
  useFrame(({ clock }) => {
    pose.speaking = speaking
    if (g.current) {
      const t = clock.elapsedTime
      g.current.position.y = (aspect > 1.25 ? -0.72 : -0.95) + Math.sin(t * 1.2) * 0.05
      g.current.rotation.z = Math.sin(t * 0.8) * 0.04
    }
  })
  // inside the visible frame (wide screens are shifted right by the framing offset)
  const x = aspect > 1.25 ? 1.05 * Math.min(1.5, aspect / 1.6) : 0.5
  return createPortal(
    <group ref={g} position={[x, -0.72, -5]} rotation-y={-0.5} scale={aspect > 1.25 ? 0.58 : 0.42}>
      <LunaModel pose={pose} />
    </group>,
    camera,
  )
}

const TIERS: QualityTier[] = ['low', 'medium', 'high']

export function LabUniverse({ stations, progress, paused, speaking }: { stations: Station[]; progress: { current: number }; paused: boolean; speaking: boolean }) {
  const [tier, setTier] = useState<QualityTier>('high')
  const [near, setNear] = useState(0)
  const [aspect, setAspect] = useState(() => (typeof window === 'undefined' ? 1.6 : window.innerWidth / Math.max(1, window.innerHeight)))
  useEffect(() => {
    const on = () => setAspect(window.innerWidth / Math.max(1, window.innerHeight))
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  const list = useMemo(() => shots(stations, aspect), [stations, aspect])
  const registry = useMemo(() => createLabelRegistry(), []) // the stations' labels stay hidden in the film
  // the film stays cinematic on every tier; glass is the cheaper kind (several labs are drawn at once)
  const q: QualitySettings = useMemo(() => ({ ...QUALITY[tier], materials: tier === 'high' ? 'standard' : QUALITY[tier].materials }), [tier])
  const focus = list[Math.min(near, list.length - 1)]
  const reflect = tier !== 'low'

  const fx: ReactElement[] = [...occlusion(q, 5)]
  if (q.bloom > 0) fx.push(<Bloom key="bloom" mipmapBlur luminanceThreshold={POST.bloomThreshold} luminanceSmoothing={POST.bloomSmoothing} intensity={q.bloom * 1.3} />)
  fx.push(<Vignette key="vig" offset={0.22} darkness={0.62} />)
  fx.push(<ToneMapping key="tm" mode={ToneMappingMode.ACES_FILMIC} />)
  fx.push(...antialias(q))

  return (
    <div className="stage3d universe3d">
      <Canvas frameloop={paused ? 'never' : 'always'} shadows dpr={q.dpr} camera={{ fov: 32, near: 0.05, far: 400, position: [0, 3, 10] }} gl={{ antialias: true }}>
        <LabelContext.Provider value={registry}>
          <PerformanceMonitor onDecline={() => setTier((t) => TIERS[Math.max(0, TIERS.indexOf(t) - 1)])} flipflops={2} />
          <color attach="background" args={[ENV.fog]} />
          <fog attach="fog" args={[ENV.fog, 10, 34]} />
          <SkyDome env={ENV} centre={new THREE.Vector3(((stations.length - 1) * STATION_GAP) / 2, 0, 0)} size={9} />
          {focus && <LightingRig env={ENV} size={Math.max(4, focus.size)} centre={focus.target} quality={q} envIntensity={1} />}

          {/* a dark, softly reflective gallery floor with a fine grid */}
          <mesh rotation-x={-Math.PI / 2} position={[((stations.length - 1) * STATION_GAP) / 2, -0.004, 0]} receiveShadow>
            <planeGeometry args={[stations.length * STATION_GAP + 80, 90]} />
            {reflect ? (
              <MeshReflectorMaterial blur={[400, 120]} resolution={tier === 'high' ? 1024 : 512} mixBlur={1} mixStrength={3.2} roughness={0.85} depthScale={0.9} minDepthThreshold={0.35} maxDepthThreshold={1.4} color="#0b1220" metalness={0.5} mirror={0.55} />
            ) : (
              <meshStandardMaterial color="#0b1220" roughness={0.6} metalness={0.3} />
            )}
          </mesh>
          <Grid position={[0, 0.002, 0]} args={[10, 10]} cellSize={0.5} cellThickness={0.6} cellColor="#2b4a7a" sectionSize={2.5} sectionThickness={1} sectionColor="#4f7fd0" fadeDistance={26} fadeStrength={1.6} followCamera infiniteGrid />

          {stations.map((st, i) =>
            st.figure && Math.abs(i - near) <= 1 ? (
              <group key={st.name} position={list[i].offset}>
                <FigureContent figure={st.figure} quality={q} />
              </group>
            ) : null,
          )}

          <JourneyCamera list={list} progress={progress} onNear={setNear} />
          <GuideLuna speaking={speaking} />
          <EffectComposer key={tier} multisampling={q.multisampling}>
            {fx}
          </EffectComposer>
        </LabelContext.Provider>
      </Canvas>
    </div>
  )
}
