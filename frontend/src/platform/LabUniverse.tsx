// The homepage showreel: each stop is the same live scene the student gets when they open that lab
// (the Infinite Desk room and the real kit), driven by the engine's own run; Dr. Toby presents from the corner.
// Scroll moves from stop to stop; a short fade covers each change of scene.
// Presentation only: every scene value comes from the engine's results; nothing here computes physics.

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { DPR } from '../shorts/renderScale'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { CutState } from '../shorts/cutaway'
import { liveDefFor } from '../shorts/liveScene'
import { Effects } from '../shorts/ShortPlayer'
import { Toby2D } from '../toby/Toby2D'
import { ROOM_BACKGROUND, StudioReflections } from '../shorts/studio'
import type { ShortDef } from '../shorts/types'
import type { Figure } from './figure'

export interface Station {
  name: string
  figure: Figure | null
  params?: Record<string, number | string> // the engine's inputs for this run (its defaults)
}

type V3 = [number, number, number]

/** Where the caption leaves room for the experiment: right of it on wide screens, above it on tall ones. */
function region(aspect: number) {
  return aspect > 1.25 ? { fw: 0.52, fh: 0.78, x: -0.22, y: 0 } : { fw: 0.86, fh: 0.52, x: 0, y: 0.2 }
}

interface Fit {
  centre: THREE.Vector3
  dir: THREE.Vector3
  dist: number
}

/** Measures what is on the desk (the kit, not the room) and finds the distance that fits it in the free region. */
function measure(scene: THREE.Scene, view: { cam: V3; look: V3 }, aspect: number, fov: number): Fit | null {
  const box = new THREE.Box3()
  const one = new THREE.Box3()
  scene.updateMatrixWorld(true)
  scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!(m.isMesh || (o as THREE.Points).isPoints)) return
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible || p.userData.room) return
    one.setFromObject(o)
    if (one.isEmpty()) return
    const s = one.getSize(new THREE.Vector3())
    if (Math.max(s.x, s.y, s.z) > 110) return // room-sized helpers and stretched glow shapes (the kit is under a metre)
    const mat = (m.material ?? null) as THREE.Material | THREE.Material[] | null
    const faint = (x: THREE.Material) => x.transparent && x.opacity < 0.15
    if (mat && (Array.isArray(mat) ? mat.every(faint) : faint(mat))) return // near-invisible effects
    box.union(one)
  })
  if (box.isEmpty()) return null
  const centre = box.getCenter(new THREE.Vector3())
  const dir = new THREE.Vector3(...view.cam).sub(new THREE.Vector3(...view.look)).normalize()
  const right = new THREE.Vector3().crossVectors(THREE.Object3D.DEFAULT_UP, dir).normalize()
  const up = new THREE.Vector3().crossVectors(dir, right)
  let hw = 0
  let hh = 0
  let hd = 0
  for (let i = 0; i < 8; i++) {
    const c = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre)
    hw = Math.max(hw, Math.abs(c.dot(right)))
    hh = Math.max(hh, Math.abs(c.dot(up)))
    hd = Math.max(hd, Math.abs(c.dot(dir)))
  }
  const r = region(aspect)
  const t = Math.tan(((fov / 2) * Math.PI) / 180)
  const dist = Math.max(hh / (t * r.fh), hw / (t * aspect * r.fw)) + hd
  return { centre, dir, dist }
}

/** Reads the scroll position each frame: which stop is current, and how far through a change we are. */
function Watch({ progress, onNear, fade, ready }: { progress: { current: number }; onNear: (i: number) => void; fade: React.RefObject<HTMLDivElement | null>; ready: { current: boolean } }) {
  const near = useRef(-1)
  useFrame(() => {
    const u = Math.max(0, progress.current)
    const n = Math.round(u)
    if (n !== near.current) {
      near.current = n
      onNear(n)
    }
    // a soft cover halfway between two stops, so one scene can give way to the next (and while a scene is framed)
    const d = Math.abs(u - n) // 0 at a stop, 0.5 halfway
    const o = ready.current ? Math.min(1, Math.max(0, (d - 0.22) / 0.24)) : 1
    if (fade.current) fade.current.style.opacity = String(o * o * (3 - 2 * o))
  })
  return null
}

/** Frames the stop once its scene has loaded, then sways slowly around it; the subject sits clear of the caption. */
function ReelCamera({ view, progress, ready }: { view: { cam: V3; look: V3; fov?: number }; progress: { current: number }; ready: { current: boolean } }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const scene = useThree((s) => s.scene)
  const size = useThree((s) => s.size)
  const aspect = size.width / Math.max(1, size.height)
  const fit = useRef<Fit | null>(null) // where the camera is heading
  const now = useRef<Fit | null>(null) // where it is (eases towards `fit`)
  const born = useRef(-1)
  const passes = useRef(0)
  const v = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => {
    fit.current = null
    now.current = null
    born.current = -1
    passes.current = 0
    ready.current = false
  }, [view, aspect, ready])
  useEffect(() => {
    const r = region(aspect)
    camera.fov = view.fov ?? 30
    camera.setViewOffset(size.width, size.height, r.x * size.width, r.y * size.height, size.width, size.height)
    camera.updateProjectionMatrix()
  }, [camera, view, aspect, size.width, size.height])
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    if (born.current < 0) born.current = t
    // measure a moment after the scene appears, and again as its models finish loading
    const due = [0.25, 1.2, 3][passes.current]
    if (due !== undefined && t - born.current >= due) {
      passes.current++
      const m = measure(scene, view, aspect, camera.fov)
      if (m) fit.current = m
    }
    if (!fit.current) {
      camera.position.set(...view.cam)
      camera.lookAt(...view.look)
      return
    }
    if (!now.current) now.current = { centre: fit.current.centre.clone(), dir: fit.current.dir.clone(), dist: fit.current.dist }
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 4)
    now.current.centre.lerp(fit.current.centre, k)
    now.current.dist += (fit.current.dist - now.current.dist) * k
    ready.current = true
    const f = now.current
    const d = Math.abs(progress.current - Math.round(progress.current)) // 0 at a stop, 0.5 mid-change
    v.copy(f.dir).applyAxisAngle(THREE.Object3D.DEFAULT_UP, Math.sin(t * 0.15) * 0.14).multiplyScalar(f.dist * (1.04 + d * 0.4))
    camera.position.copy(f.centre).add(v)
    camera.position.y += Math.sin(t * 0.17) * f.dist * 0.006
    camera.lookAt(f.centre)
  })
  return null
}

/** One stop: the lab's own scene, set from the engine's run. */
function Stop({ def, station }: { def: ShortDef; station: Station }) {
  const live = useMemo<CutState>(() => {
    const results = Object.fromEntries((station.figure?.readouts ?? []).map((r) => [r.id, r.value]))
    return { ...def.initial, ...def.live!.map(station.params ?? {}, results), liveMode: 1 }
  }, [def, station])
  return <def.Scene live={live} tags={[]} />
}

export function LabUniverse({ stations, progress, paused, speaking }: { stations: Station[]; progress: { current: number }; paused: boolean; speaking: boolean }) {
  const [near, setNear] = useState(0)
  const fade = useRef<HTMLDivElement>(null)
  const ready = useRef(false)
  const station = stations[Math.min(near, stations.length - 1)]
  const def = station?.figure ? liveDefFor(station.name, station.params ?? {}) : null
  const view = def?.live?.view
  const focus = useMemo(() => ({ target: new THREE.Vector3(...(view?.look ?? [0, 0, 0])), range: 70 }), [view])

  return (
    <div className="stage3d universe3d">
      <Canvas
        frameloop={paused ? 'never' : 'always'}
        shadows="soft"
        dpr={DPR}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
        camera={{ fov: 30, near: 0.05, far: 600, position: [0, 40, 120] }}
        onCreated={({ scene }) => {
          scene.background = new THREE.Color(ROOM_BACKGROUND)
        }}
      >
        <Watch progress={progress} onNear={setNear} fade={fade} ready={ready} />
        <StudioReflections />
        {def && view && (
          <>
            <Stop key={station.name} def={def} station={station} />
            <ReelCamera key={`camera-${station.name}`} view={view} progress={progress} ready={ready} />
          </>
        )}
        <Effects focus={focus} />
      </Canvas>
      <div className="toby-corner reel-toby" aria-hidden>
        <Toby2D chatter={speaking} />
      </div>
      <div ref={fade} className="universe-fade" style={{ position: 'absolute', inset: 0, background: ROOM_BACKGROUND, opacity: 1, pointerEvents: 'none' }} aria-hidden />
    </div>
  )
}
