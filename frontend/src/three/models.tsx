// Lab hardware modelled in Blender (assets/blender/build_parts.py), compressed with meshopt and served from
// /models. Each model streams in behind a procedural stand-in and falls back to it if loading fails.
// Presentation only: sizes that depend on the physics are set by the caller from the engine's numbers.

import { useGLTF } from '@react-three/drei'
import type { ThreeElements } from '@react-three/fiber'
import { Component, Suspense, useMemo, type ReactNode } from 'react'
import * as THREE from 'three'

export type ModelName = 'bench_rail' | 'bench_carriage' | 'lens_mount' | 'stand_base' | 'stand_rod' | 'boss_clamp' | 'string_clamp' | 'satellite' | 'battery' | 'pulley' | 'mass_hanger' | 'launcher' | 'launch_pad'

const url = (n: ModelName) => `/models/${n}.glb`

function Loaded({ name }: { name: ModelName }) {
  // no Draco (its decoder would come from a third-party CDN); the meshopt decoder ships with the app
  const { scene } = useGLTF(url(name), false, true)
  const obj = useMemo(() => {
    const c = scene.clone(true)
    c.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
        // a single non-finite normal shades as NaN, and bloom spreads NaN over the whole frame
        const n = m.geometry.getAttribute('normal')
        if (n && !(n.array as Float32Array).every(Number.isFinite)) m.geometry.computeVertexNormals()
      }
    })
    return c
  }, [scene])
  return <primitive object={obj} />
}

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** A Blender-made part; `fallback` is drawn while it loads and if it can't be loaded. */
export function Model({ name, fallback = null, ...group }: { name: ModelName; fallback?: ReactNode } & ThreeElements['group']) {
  return (
    <group {...group}>
      <Boundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <Loaded name={name} />
        </Suspense>
      </Boundary>
    </group>
  )
}

export function preloadModels(names: ModelName[]) {
  for (const n of names) useGLTF.preload(url(n), false, true)
}
