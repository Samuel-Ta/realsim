// The live lab: an experiment's Infinite Desk scene, driven by the engine instead of a script. The
// student orbits the camera; every slider change re-runs the engine, and the scene follows its inputs
// and results (the scene's sizes are drawn to fit the desk; timings and angles are the engine's).

import { OrbitControls } from '@react-three/drei'
import { DPR } from './renderScale'
import { Canvas } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { CutState } from './cutaway'
import { SHORTS } from './index'
import { worldsLive } from './worldsShort'
import { Effects } from './ShortPlayer'
import { Toby2D } from '../toby/Toby2D'
import { ROOM_BACKGROUND, StudioReflections } from './studio'
import type { ShortDef } from './types'

export function liveDefFor(engine: string, params: Record<string, number | string>): ShortDef | null {
  // the built films' scenes have no feed film of their own, but their labs are live too
  const def = [...SHORTS, worldsLive].find((s) => s.lab === `engine:${engine}`)
  if (!def?.live) return null
  if (def.live.supports && !def.live.supports(params)) return null
  return def
}

export function LiveScene({ def, results, params, paused = false }: { def: ShortDef; results: Record<string, number | null>; params: Record<string, number | string>; paused?: boolean }) {
  // one scene-value object for the life of the lab; the engine's numbers are written into it on each run
  const live = useMemo<CutState>(() => ({ ...def.initial }), [def])
  Object.assign(live, def.live!.map(params, results), { liveMode: 1 })
  const v = def.live!.view
  const focus = useMemo(() => ({ target: new THREE.Vector3(...v.look), range: 60 }), [v])
  return (
    <div className="stage3d live3d" data-engine={def.lab}>
      <Canvas
        frameloop={paused ? 'never' : 'always'}
        shadows="soft"
        dpr={DPR}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
        camera={{ fov: v.fov ?? 30, near: 0.05, far: 600, position: v.cam }}
        onCreated={({ scene }) => {
          scene.background = new THREE.Color(ROOM_BACKGROUND)
        }}
      >
        <StudioReflections />
        <def.Scene live={live} tags={[]} />
        <OrbitControls makeDefault enableDamping dampingFactor={0.08} target={v.look} minDistance={8} maxDistance={220} maxPolarAngle={Math.PI * 0.49} />
        <Effects focus={focus} />
      </Canvas>
      <div className="toby-corner lab-toby" aria-hidden>
        <Toby2D />
      </div>
    </div>
  )
}
