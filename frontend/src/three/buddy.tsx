// Buddy's presence in the scene: a geometric guide light. It flies to what the lesson is about,
// pulses while speaking, traces a line to a force, and opens into a construction frame during the
// decomposition. Presentation only: it reads the scene, it never changes it.

import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { SceneGraph } from '../scene/SceneGraph'
import { MOTION_COLORS } from './config/palettes'
import type { BuddyState, Poses } from './view'

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2])

/** Where a target id is right now: a force's tip, a contact point, or an object. */
export function targetPoint(scene: SceneGraph, poses: Poses, id: string | null, out: THREE.Vector3): boolean {
  if (!id) return false
  const f = scene.physical.forces.find((x) => x.id === id)
  if (f) {
    const body = poses.bodies.get(f.body)
    const len = scene.visual.forces.find((d) => d.force_id === id)?.length ?? 0
    if (!body) return false
    out.copy(body.p).add(v3(f.offset)).addScaledVector(v3(f.vector).normalize(), len * 0.7)
    return true
  }
  const c = scene.physical.constraints.find((x) => x.id === id)
  if (c?.point) {
    const owner = scene.physical.objects.find((o) => o.id === c.bodies[0])
    out.copy(v3(c.point))
    const now = owner ? poses.bodies.get(owner.id) : undefined
    if (owner && now) out.add(now.p.clone().sub(v3(owner.position)))
    return true
  }
  const b = poses.bodies.get(id)
  if (b) {
    out.copy(b.p)
    return true
  }
  const o = scene.physical.objects.find((x) => x.id === id)
  if (o) {
    out.copy(v3(o.position))
    return true
  }
  return false
}

export function BuddyOrb({ scene, poses, buddy, size, emphasis }: { scene: SceneGraph; poses: Poses; buddy: BuddyState; size: number; emphasis: number }) {
  const root = useRef<THREE.Group>(null)
  const shell = useRef<THREE.Mesh>(null)
  const core = useRef<THREE.Mesh>(null)
  const motes = useRef<THREE.Group>(null)
  const halo = useRef<THREE.Mesh>(null)
  const { camera } = useThree()
  const pos = useMemo(() => new THREE.Vector3(), [])
  const goal = useMemo(() => new THREE.Vector3(), [])
  const tgt = useMemo(() => new THREE.Vector3(), [])
  const placed = useRef(false)
  const trace = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
    const l = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: MOTION_COLORS.buddy, dashSize: size * 0.02, gapSize: size * 0.012, transparent: true, opacity: 0, depthTest: false, toneMapped: false }))
    l.renderOrder = 12
    return l
  }, [size])
  const haloMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(MOTION_COLORS.buddy) }, uAlpha: { value: 0.5 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
          void main() { float d = length(vUv - 0.5) * 2.0; float a = pow(smoothstep(1.0, 0.0, d), 2.2); gl_FragColor = vec4(uColor * 1.4, a * uAlpha); }`,
      }),
    [],
  )
  const [b0, b1] = scene.visual.bounds
  const rest = useMemo(() => new THREE.Vector3(b0[0] + (b1[0] - b0[0]) * 0.18, b1[1] * 0.85, size * 0.2), [b0, b1, size])
  const visible = buddy.active || emphasis > 1.2

  useFrame(({ clock }, dt) => {
    if (!root.current) return
    root.current.visible = visible
    if (!visible) return
    const t = clock.elapsedTime
    const hasTarget = targetPoint(scene, poses, buddy.target, tgt)
    if (hasTarget) goal.copy(tgt).add(new THREE.Vector3(-size * 0.16, size * 0.16, size * 0.12))
    else goal.copy(rest)
    goal.y += Math.sin(t * 1.3) * size * 0.012 // a gentle hover
    if (!placed.current) {
      pos.copy(goal)
      placed.current = true
    }
    pos.lerp(goal, 1 - Math.exp(-dt * 3.5))
    root.current.position.copy(pos)
    const speak = buddy.speaking ? 1 + 0.14 * Math.sin(t * 13) * Math.sin(t * 3.1) : 1
    const construct = buddy.mode === 'construct'
    if (shell.current) {
      shell.current.rotation.x += dt * (construct ? 1.4 : 0.35)
      shell.current.rotation.y += dt * (construct ? 1.9 : 0.5)
      shell.current.scale.setScalar((construct ? 1.7 : 1) * speak)
    }
    if (core.current) {
      core.current.scale.setScalar(speak)
      ;(core.current.material as THREE.MeshStandardMaterial).emissiveIntensity = buddy.speaking ? 3.6 : 2.4
    }
    if (motes.current) motes.current.rotation.y += dt * (buddy.speaking ? 2.6 : 1.1)
    if (halo.current) {
      halo.current.quaternion.copy(camera.quaternion)
      haloMat.uniforms.uAlpha.value = (buddy.speaking ? 0.7 : 0.45) * Math.min(1, emphasis)
    }
    // the trace line from Buddy to what it's explaining
    const tracing = hasTarget && (buddy.mode === 'trace' || buddy.mode === 'point' || construct)
    const a = trace.geometry.getAttribute('position') as THREE.BufferAttribute
    a.setXYZ(0, pos.x, pos.y, pos.z)
    a.setXYZ(1, tgt.x, tgt.y, tgt.z)
    a.needsUpdate = true
    trace.geometry.computeBoundingSphere()
    trace.computeLineDistances()
    ;(trace.material as THREE.LineDashedMaterial).opacity = tracing ? 0.75 : 0
    trace.visible = tracing
  })

  const R = size * 0.04
  return (
    <>
      <group ref={root}>
        <mesh ref={core}>
          <sphereGeometry args={[R * 0.38, 24, 16]} />
          <meshStandardMaterial color={MOTION_COLORS.buddy} emissive={MOTION_COLORS.buddy} emissiveIntensity={2.4} toneMapped={false} />
        </mesh>
        <mesh ref={shell}>
          <icosahedronGeometry args={[R, 1]} />
          <meshBasicMaterial color={MOTION_COLORS.buddy} wireframe transparent opacity={0.55} toneMapped={false} />
        </mesh>
        <group ref={motes}>
          {Array.from({ length: 6 }, (_, i) => {
            const a = (i / 6) * Math.PI * 2
            return (
              <mesh key={i} position={[Math.cos(a) * R * 1.6, Math.sin(a * 2) * R * 0.4, Math.sin(a) * R * 1.6]}>
                <sphereGeometry args={[R * 0.08, 8, 6]} />
                <meshBasicMaterial color={MOTION_COLORS.buddy} toneMapped={false} />
              </mesh>
            )
          })}
        </group>
        <mesh ref={halo} material={haloMat}>
          <planeGeometry args={[R * 6, R * 6]} />
        </mesh>
      </group>
      <primitive object={trace} />
    </>
  )
}
