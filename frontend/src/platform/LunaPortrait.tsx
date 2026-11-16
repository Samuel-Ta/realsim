// Luna on her own: a small transparent 3D canvas for the homepage and anywhere the tutor is introduced.
// Presentation only.

import { ContactShadows, Environment, Float } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { STUDIO_HDRI } from '../three/environment'
import { LunaModel, type LunaPose } from '../three/luna'

export function LunaPortrait({ speaking = false, pointing = false, paused = false, className }: { speaking?: boolean; pointing?: boolean; paused?: boolean; className?: string }) {
  const pose = useMemo<LunaPose>(() => ({ speaking, pointing }), [speaking, pointing])
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.01 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={box} className={`luna-portrait ${className ?? ''}`}>
      <Canvas frameloop={paused || !seen ? 'never' : 'always'} dpr={[1, 2]} shadows gl={{ alpha: true, antialias: true }} camera={{ fov: 30, position: [0.35, 0.15, 3.1] }} style={{ background: 'transparent' }}>
        <ambientLight intensity={0.35} />
        <directionalLight position={[-2, 3, 3]} intensity={2.2} castShadow shadow-mapSize={[1024, 1024]} />
        <directionalLight position={[2.5, 1, -1.5]} intensity={1.2} color="#bcd0ff" />
        <Suspense fallback={null}>
          <Environment files={STUDIO_HDRI} environmentIntensity={0.55} />
        </Suspense>
        <Float speed={1.2} rotationIntensity={0.15} floatIntensity={0.35}>
          <group rotation-y={0.12} position={[0, 0.05, 0]}>
            <LunaModel pose={pose} />
          </group>
        </Float>
        <ContactShadows position={[0, -0.82, 0]} scale={2.4} blur={2.4} opacity={0.35} far={1.2} />
      </Canvas>
    </div>
  )
}
