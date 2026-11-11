// Motion as visual storytelling: velocity trail, acceleration wake, event ghosts, contact activity
// and friction particles. Everything reads the simulation timeline by time (never the rendered
// frame), so the same playback time always shows the same picture.

import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PhysicalObject, SceneGraph } from '../scene/SceneGraph'
import { stateAt } from '../scene/timeline'
import { MOTION, PARTICLES } from './config/grammar'
import { MOTION_COLORS } from './config/palettes'
import type { QualitySettings } from './config/rendering'
import { dissipationRate, slipSpeed } from './truth/visualTruth'
import type { Poses } from './view'

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2])

/** A tapered, fading ribbon of where the body was over the last moment of simulation time. */
export function VelocityTrail({ scene, bodyId, poses, size, emphasis, quality }: { scene: SceneGraph; bodyId: string; poses: Poses; size: number; emphasis: number; quality: QualitySettings }) {
  const n = quality.trails === 'full' ? 64 : quality.trails === 'reduced' ? 32 : 12
  const mesh = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3))
    g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(n * 2), 1))
    const idx: number[] = []
    for (let i = 0; i < n - 1; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2)
    g.setIndex(idx)
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(MOTION_COLORS.velocity) }, uAlpha: { value: 1 } },
      vertexShader: /* glsl */ `attribute float aT; varying float vT; void main() { vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uAlpha; varying float vT;
        void main() { gl_FragColor = vec4(uColor * (1.2 + vT * 1.6), vT * vT * 0.85 * uAlpha); }`,
    })
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    mesh.renderOrder = 5
    return mesh
  }, [n])
  useFrame(() => {
    const tl = scene.timeline
    if (!tl) return
    const t1 = poses.t
    const t0 = Math.max(0, t1 - MOTION.trailSeconds)
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
    const at = mesh.geometry.getAttribute('aT') as THREE.BufferAttribute
    const w = size * MOTION.trailWidth
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < n; i++) pts.push(v3(stateAt(tl, t0 + ((t1 - t0) * i) / (n - 1)).bodies[bodyId].p))
    let moving = 0
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)]
      const b = pts[Math.min(n - 1, i + 1)]
      const tan = b.clone().sub(a)
      moving = Math.max(moving, tan.length())
      const perp = new THREE.Vector3(-tan.y, tan.x, 0).normalize()
      if (!Number.isFinite(perp.x)) perp.set(0, 1, 0)
      const u = i / (n - 1)
      const half = w * u
      pos.setXYZ(2 * i, pts[i].x + perp.x * half, pts[i].y + perp.y * half, pts[i].z + 0.001)
      pos.setXYZ(2 * i + 1, pts[i].x - perp.x * half, pts[i].y - perp.y * half, pts[i].z + 0.001)
      at.setX(2 * i, u)
      at.setX(2 * i + 1, u)
    }
    pos.needsUpdate = true
    at.needsUpdate = true
    ;(mesh.material as THREE.ShaderMaterial).uniforms.uAlpha.value = emphasis
    mesh.visible = moving > 1e-5 && emphasis > 0
  })
  return <primitive object={mesh} />
}

/** A golden glow behind an accelerating body; its size is a visual gain on |a| from the timeline. */
export function AccelerationWake({ scene, bodyId, poses, size, emphasis }: { scene: SceneGraph; bodyId: string; poses: Poses; size: number; emphasis: number }) {
  const ref = useRef<THREE.Mesh>(null)
  const { camera } = useThree()
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(MOTION_COLORS.acceleration) }, uAlpha: { value: 0 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
          void main() { float d = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(uColor * 1.5, a * a * uAlpha); }`,
      }),
    [],
  )
  useFrame(() => {
    const tl = scene.timeline
    if (!tl || !ref.current) return
    const b = stateAt(tl, poses.t).bodies[bodyId]
    if (!b) return
    const a = v3(b.a)
    const mag = a.length()
    const moving = Math.hypot(...b.v) > 1e-3
    ref.current.visible = moving && mag > 0.05 && emphasis > 0
    if (!ref.current.visible) return
    const r = Math.min(size * 0.25, size * 0.04 + mag * MOTION.wakeGain * 0.1 * size)
    ref.current.position.copy(v3(b.p)).addScaledVector(a.normalize(), -r * 0.6)
    ref.current.quaternion.copy(camera.quaternion)
    ref.current.scale.setScalar(r * 2)
    mat.uniforms.uAlpha.value = 0.55 * emphasis
  })
  return (
    <mesh ref={ref} material={mat} renderOrder={4}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  )
}

/**
 * When playback passes an event, a translucent copy marks where it happened and fades. With several
 * bodies, only those the event changes (their velocity jumps) are marked; `announce` (one instance)
 * reports the event to the stage for camera and post-processing cues.
 */
export function EventGhosts({ scene, poses, body, onEvent, announce = true, multi = false }: { scene: SceneGraph; poses: Poses; body: PhysicalObject | undefined; onEvent: (type: string, time: number) => void; announce?: boolean; multi?: boolean }) {
  const last = useRef(poses.t)
  const pool = useRef<{ born: number; p: THREE.Vector3; q: THREE.Quaternion }[]>([])
  const meshes = useRef<(THREE.Mesh | null)[]>([])
  const geometry = useMemo(() => {
    if (!body) return null
    return body.type === 'ball' ? new THREE.SphereGeometry(body.dimensions.radius, 24, 16) : new THREE.BoxGeometry(body.dimensions.side, body.dimensions.side, body.dimensions.side * 1.3)
  }, [body])
  useFrame(() => {
    const tl = scene.timeline
    const now = performance.now()
    if (tl && poses.t > last.current) {
      for (const e of tl.events) {
        if (e.time > last.current && e.time <= poses.t) {
          const id = body?.id ?? 'body'
          const pre = e.pre.bodies[id]
          const post = e.post.bodies[id]
          const changed = !multi || (!!pre && !!post && Math.hypot(pre.v[0] - post.v[0], pre.v[1] - post.v[1], pre.v[2] - post.v[2]) > 1e-9)
          if (pre && changed) pool.current.push({ born: now, p: v3(pre.p), q: new THREE.Quaternion(pre.q[1], pre.q[2], pre.q[3], pre.q[0]) })
          if (announce) onEvent(e.type, e.time)
        }
      }
    }
    if (poses.t < last.current) pool.current = [] // scrubbed back: start clean
    last.current = poses.t
    pool.current = pool.current.filter((g) => now - g.born < MOTION.ghostFade * 1000).slice(-4)
    meshes.current.forEach((m, i) => {
      if (!m) return
      const g = pool.current[i]
      m.visible = !!g
      if (!g) return
      m.position.copy(g.p)
      m.quaternion.copy(g.q)
      const u = (now - g.born) / (MOTION.ghostFade * 1000)
      ;(m.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - u)
      m.scale.setScalar(1 + 0.15 * u)
    })
  })
  if (!geometry) return null
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} ref={(m) => void (meshes.current[i] = m)} geometry={geometry} visible={false} renderOrder={4}>
          <meshBasicMaterial color={MOTION_COLORS.construction} transparent opacity={0} depthWrite={false} wireframe />
        </mesh>
      ))}
    </>
  )
}

/**
 * Contact activity (not a stress map): a steady ring while static friction holds, streaks streaming
 * along the slope while sliding, plus a small warm light. Intensity follows the friction in play.
 */
export function ContactActivity({ scene, poses, size, emphasis, quality }: { scene: SceneGraph; poses: Poses; size: number; emphasis: number; quality: QualitySettings }) {
  const contact = scene.physical.constraints.find((c) => c.type === 'contact')
  const owner = contact ? scene.physical.objects.find((o) => o.id === contact.bodies[0]) : undefined
  const W = scene.physical.forces.find((f) => f.kind === 'gravity')?.magnitude ?? 1
  const disc = useRef<THREE.Mesh>(null)
  const light = useRef<THREE.PointLight>(null)
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uKinetic: { value: 0 },
          uIntensity: { value: 0 },
          uStatic: { value: new THREE.Color(MOTION_COLORS.contactStatic) },
          uSlide: { value: new THREE.Color(MOTION_COLORS.contactKinetic) },
          uSlip: { value: 0 },
        },
        vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uKinetic; uniform float uIntensity; uniform vec3 uStatic; uniform vec3 uSlide; uniform float uSlip;
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            float body = smoothstep(1.0, 0.2, r);
            float rings = 0.5 + 0.5 * sin(r * 18.0 - uTime * 2.0);
            float streaks = smoothstep(0.7, 1.0, sin((p.x * 6.0 - uTime * (2.0 + uSlip * 3.0)) * 3.14159) * (0.6 + 0.4 * sin(p.y * 23.0)));
            vec3 c = mix(uStatic * (0.4 + 0.6 * rings), uSlide * (0.5 + 1.2 * streaks), uKinetic);
            gl_FragColor = vec4(c * 1.6, body * uIntensity * (0.35 + 0.65 * mix(rings, streaks, uKinetic)));
          }`,
      }),
    [],
  )
  useFrame(({ clock }) => {
    if (!contact?.point || !contact.normal || !owner || !disc.current) return
    const now = poses.bodies.get(owner.id)
    const pt = v3(contact.point)
    if (now) pt.add(now.p.clone().sub(v3(owner.position)))
    const n = v3(contact.normal).normalize()
    const friction = scene.physical.forces.find((f) => f.kind === 'friction' && (f.regimes === null || f.regimes.includes(poses.regime)))
    const kinetic = friction ? friction.symbol.includes('ₖ') : false
    const level = friction ? Math.min(1, 0.35 + friction.magnitude / W) : 0.25
    const intensity = level * emphasis * (quality.contact === 'static' ? 0.6 : 1)
    disc.current.position.copy(pt).addScaledVector(n, size * 0.002)
    // the disc lies in the contact plane, its streak direction along the slope
    const along = new THREE.Vector3(n.y, -n.x, 0).normalize()
    disc.current.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, new THREE.Vector3().crossVectors(n, along), n))
    mat.uniforms.uTime.value = quality.contact === 'static' ? 0 : clock.elapsedTime
    mat.uniforms.uKinetic.value += ((kinetic ? 1 : 0) - mat.uniforms.uKinetic.value) * 0.15
    mat.uniforms.uIntensity.value = intensity
    mat.uniforms.uSlip.value = Math.min(3, slipSpeed(scene, poses.t))
    disc.current.visible = intensity > 0.02
    if (light.current) {
      const sweep = kinetic ? Math.sin(clock.elapsedTime * 6) * size * 0.04 : 0
      light.current.position.copy(pt).addScaledVector(n, size * 0.05).addScaledVector(along, sweep)
      light.current.intensity = intensity * (kinetic ? 1.4 : 0.6) * size
      light.current.color.set(kinetic ? MOTION_COLORS.contactKinetic : MOTION_COLORS.contactStatic)
    }
  })
  if (!contact) return null
  const r = size * 0.09
  return (
    <>
      <mesh ref={disc} material={mat} renderOrder={4}>
        <planeGeometry args={[r * 2, r * 2]} />
      </mesh>
      {quality.contact !== 'static' && <pointLight ref={light} distance={size * 0.6} decay={2} intensity={0} />}
    </>
  )
}

/**
 * Friction particles: emitted at the contact at a rate set by the real rate of work done by kinetic
 * friction (μk·N·|v_slip|, from the timeline). A visual encoding of dissipation, not a temperature.
 */
export function DissipationParticles({ scene, poses, size, emphasis, quality }: { scene: SceneGraph; poses: Poses; size: number; emphasis: number; quality: QualitySettings }) {
  const count = PARTICLES[quality.particles === 'full' ? 'high' : quality.particles === 'reduced' ? 'medium' : 'low']
  const inst = useRef<THREE.InstancedMesh>(null)
  const state = useMemo(
    () => ({
      p: Array.from({ length: count }, () => new THREE.Vector3()),
      v: Array.from({ length: count }, () => new THREE.Vector3()),
      life: new Float32Array(count),
      next: 0,
      debt: 0,
      lastT: 0,
    }),
    [count],
  )
  const contact = scene.physical.constraints.find((c) => c.type === 'contact')
  const owner = contact ? scene.physical.objects.find((o) => o.id === contact.bodies[0]) : undefined
  const W = scene.physical.forces.find((f) => f.kind === 'gravity')?.magnitude ?? 1
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  useFrame((_, dtReal) => {
    const mesh = inst.current
    if (!mesh || !contact?.point || !contact.normal || !owner) return
    const dt = Math.min(dtReal, 0.05)
    const advancing = poses.t > state.lastT + 1e-6
    state.lastT = poses.t
    const now = poses.bodies.get(owner.id)
    const pt = v3(contact.point)
    if (now) pt.add(now.p.clone().sub(v3(owner.position)))
    const n = v3(contact.normal).normalize()
    if (advancing && emphasis > 0) {
      // the emission rate follows the physical rate of dissipation, relative to the weight's scale
      const rate = dissipationRate(scene.timeline, poses.t)
      state.debt += Math.min(140, (rate / W) * 55 * emphasis) * dt
      const vb = scene.timeline ? v3(stateAt(scene.timeline, poses.t).bodies[owner.id]?.v ?? [0, 0, 0]) : new THREE.Vector3()
      while (state.debt >= 1) {
        state.debt -= 1
        const i = state.next++ % count
        state.p[i].copy(pt).add(new THREE.Vector3((Math.random() - 0.5) * size * 0.05, 0, (Math.random() - 0.5) * size * 0.08))
        state.v[i].copy(vb).multiplyScalar(-0.25 - Math.random() * 0.2).addScaledVector(n, (0.2 + Math.random() * 0.5) * size * 0.4)
        state.v[i].z += (Math.random() - 0.5) * size * 0.2
        state.life[i] = 0.5 + Math.random() * 0.7
      }
    }
    for (let i = 0; i < count; i++) {
      if (state.life[i] > 0) {
        state.life[i] -= dt
        state.p[i].addScaledVector(state.v[i], dt)
        state.v[i].multiplyScalar(1 - 1.8 * dt)
      }
      const s = state.life[i] > 0 ? size * 0.006 * Math.min(1, state.life[i] * 2) : 0
      m4.compose(state.p[i], q, new THREE.Vector3(s, s, s))
      mesh.setMatrixAt(i, m4)
    }
    mesh.instanceMatrix.needsUpdate = true
  })
  if (!contact) return null
  return (
    <instancedMesh ref={inst} args={[undefined, undefined, count]} frustumCulled={false} renderOrder={6}>
      <sphereGeometry args={[1, 6, 4]} />
      <meshBasicMaterial color={MOTION_COLORS.contactKinetic} transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  )
}
