// The force grammar, in four layers: the physical vector (direction from the solver, length from
// the scene's single arrow scale), a luminous body (core + soft envelope), a behaviour (stream,
// pulse, particles) and an annotation with the TRUE magnitude. Glow and motion are decorative: they
// say "look here", never "stronger".

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { ForceDisplay, ForceRecord } from '../scene/SceneGraph'
import { ARROW, FORCE_BEHAVIOUR } from './config/grammar'
import { FORCE_COLORS } from './config/palettes'
import { useLabel } from './labels'
import { forceLabel, forceNow, forceTransform } from './truth/visualTruth'
import { ease, type Poses } from './view'

const UP = new THREE.Vector3(0, 1, 0)

function envelopeMaterial(color: string) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uAlpha: { value: 1 },
      uFlow: { value: 0 }, // pulse speed along the arrow (0: steady)
      uDensity: { value: 4 },
      uDepth: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime; uniform float uAlpha; uniform float uFlow; uniform float uDensity;
      varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main() {
        float core = pow(abs(dot(normalize(vN), normalize(vView))), 1.6);
        float pulses = uFlow > 0.0 ? smoothstep(0.65, 1.0, fract(vUv.y * uDensity - uTime * uFlow)) : 0.0;
        float a = (core * 0.32 + pulses * 0.6 * core) * uAlpha * smoothstep(0.0, 0.08, vUv.y);
        gl_FragColor = vec4(uColor * (1.3 + pulses * 1.5), a);
      }`,
  })
}

/** The shared arrow body (marker, core, envelope, head); laid out imperatively by layoutArrow. */
export function ArrowBody({ color, size, alpha, glow, capped = false, depthTest = false, flow = 0, density = 4 }: { color: string; size: number; alpha: number; glow: boolean; capped?: boolean; depthTest?: boolean; flow?: number; density?: number }) {
  const r = ARROW.shaft * size
  const env = useMemo(() => envelopeMaterial(color), [color])
  useFrame(({ clock }) => {
    env.uniforms.uTime.value = clock.elapsedTime
    env.uniforms.uAlpha.value = alpha * (glow ? 1.3 : 0.8)
    env.uniforms.uFlow.value = flow
    env.uniforms.uDensity.value = density
    env.depthTest = depthTest
  })
  const intensity = glow ? ARROW.glow : ARROW.restGlow
  const core = (
    <meshStandardMaterial color={color} emissive={color} emissiveIntensity={intensity} transparent opacity={alpha} toneMapped={!glow} depthTest={depthTest} depthWrite={false} />
  )
  return (
    <>
      <mesh name="marker" renderOrder={10}>
        <sphereGeometry args={[ARROW.marker * size, 16, 12]} />
        {core}
      </mesh>
      <mesh name="shaftA" renderOrder={10}>
        <cylinderGeometry args={[r, r, 1, 16]} />
        {core}
      </mesh>
      <mesh name="shaftB" visible={capped} renderOrder={10}>
        <cylinderGeometry args={[r, r, 1, 16]} />
        {core}
      </mesh>
      <mesh name="envelope" material={env} renderOrder={9}>
        <cylinderGeometry args={[r * ARROW.envelope, r * ARROW.envelope * 0.6, 1, 24, 1, true]} />
      </mesh>
      <mesh name="head" renderOrder={10}>
        <coneGeometry args={[ARROW.headRadius * size, ARROW.headLength * size, 24]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={intensity * 1.1} transparent opacity={alpha} toneMapped={!glow} depthTest={depthTest} depthWrite={false} />
      </mesh>
    </>
  )
}

/** Lay out an arrow group from `origin` along unit `dir`, with drawn length `len`. */
export function layoutArrow(g: THREE.Group, origin: THREE.Vector3, dir: THREE.Vector3, len: number, size: number, capped: boolean) {
  g.position.copy(origin)
  g.quaternion.setFromUnitVectors(UP, dir)
  const head = ARROW.headLength * size
  const shaft = Math.max(len - head, 1e-4)
  const a = g.getObjectByName('shaftA')!
  const b = g.getObjectByName('shaftB')!
  const h = g.getObjectByName('head')!
  const e = g.getObjectByName('envelope')
  if (capped) {
    const gap = ARROW.breakGap * size
    const part = Math.max((shaft - gap) / 2, 1e-4)
    a.scale.set(1, part, 1)
    a.position.set(0, part / 2, 0)
    b.scale.set(1, part, 1)
    b.position.set(0, part + gap + part / 2, 0)
  } else {
    a.scale.set(1, shaft, 1)
    a.position.set(0, shaft / 2, 0)
  }
  if (e) {
    e.scale.set(1, shaft, 1)
    e.position.set(0, shaft / 2, 0)
  }
  h.position.set(0, shaft + head / 2, 0)
  g.visible = len > 1e-4
}

export interface ForceRibbonProps {
  force: ForceRecord
  display: ForceDisplay
  poses: Poses
  size: number
  revealedAt: number | null
  alpha: number
  glow: boolean
  depthTest: boolean
}

export function ForceRibbon({ force, display, poses, size, revealedAt, alpha, glow, depthTest }: ForceRibbonProps) {
  const g = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const color = FORCE_COLORS[force.kind]
  const offset = useMemo(() => new THREE.Vector3(...force.offset), [force.offset])
  const text = forceLabel(force)
  const label = useLabel(`force:${force.id}`, text, color)
  const html = (f: ForceRecord) => `<span class="lv">${forceLabel(f).split(' = ')[1]}</span><span class="lc"><i>${f.symbol}</i> · ${f.label}</span>`
  label.html = html(force)
  const behaviour = FORCE_BEHAVIOUR[force.kind]
  const kinetic = force.kind === 'friction' && force.symbol.includes('ₖ')
  const flow = behaviour === 'stream' ? 0.9 : kinetic ? 2.4 : behaviour === 'elastic' ? 0.6 : 0
  const density = kinetic ? 9 : 4
  const origin = useMemo(() => new THREE.Vector3(), [])
  const tip = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ clock }) => {
    if (!g.current) return
    const pose = poses.bodies.get(force.body)
    const active = force.regimes === null || force.regimes.includes(poses.regime)
    const grow = revealedAt === null ? 1 : ease((performance.now() - revealedAt) / ARROW.grow)
    const show = active && alpha > 0.01 && !!pose
    g.current.visible = show
    label.visible = show
    if (ring.current) ring.current.visible = show && (behaviour === 'pulse' || behaviour === 'wave')
    if (!show || !pose) return
    origin.copy(pose.p).add(offset)
    // a time-varying force (drag): this moment's vector and label, from the timeline
    const now = forceNow(force, poses.forces[force.id])
    if (now !== force) label.html = html(now)
    const t = forceTransform(origin, now, display, grow, force)
    layoutArrow(g.current, origin, t.direction, t.length, size, t.capped)
    tip.copy(origin).addScaledVector(t.direction, t.length)
    label.anchor.copy(tip)
    label.alpha = alpha * Math.min(1, Math.max(0, (grow - 0.6) / 0.4))
    if (ring.current && ring.current.visible) {
      // the normal force's contact pulse: an expanding ring around the application point
      const u = (clock.elapsedTime * (behaviour === 'wave' ? 0.5 : 0.8)) % 1
      ring.current.position.copy(origin)
      ring.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), t.direction)
      const sc = size * (0.02 + 0.07 * u)
      ring.current.scale.set(sc, sc, sc)
      ;(ring.current.material as THREE.MeshBasicMaterial).opacity = alpha * 0.7 * (1 - u)
    }
  })
  return (
    <>
      <group ref={g}>
        <ArrowBody color={color} size={size} alpha={alpha} glow={glow} capped={display.capped} depthTest={depthTest} flow={flow} density={density} />
      </group>
      <mesh ref={ring} renderOrder={8}>
        <torusGeometry args={[1, 0.06, 8, 48]} />
        <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  )
}
