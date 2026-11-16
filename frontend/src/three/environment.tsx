// The environments: sky dome, glass platform with a living coordinate grid, floating reference
// structures, energy-field streams, and the lighting rig. Decoration and light only: the grid is
// not a measuring scale, and nothing here reads or writes physics.

import { Environment as DreiEnvironment, Lightformer } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Suspense, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { EnvironmentSpec } from './config/environments'
import type { QualitySettings } from './config/rendering'
import { useLabel } from './labels'

export function SkyDome({ env, centre, size }: { env: EnvironmentSpec; centre: THREE.Vector3; size: number }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uHorizon: { value: new THREE.Color(env.background[0]) },
          uZenith: { value: new THREE.Color(env.background[1]) },
          uGlow: { value: new THREE.Color(env.glow) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uGlow;
          varying vec3 vDir;
          void main() {
            float h = vDir.y;
            vec3 c = mix(uHorizon, uZenith, smoothstep(-0.05, 0.65, h));
            float g = exp(-pow(distance(vDir, normalize(vec3(0.0, 0.12, -1.0))), 2.0) * 3.5);
            c += uGlow * g * 0.55;
            c *= 1.0 - 0.35 * smoothstep(0.0, -0.4, h);
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    [env],
  )
  return (
    <mesh position={centre} material={mat} renderOrder={-10}>
      <sphereGeometry args={[size * 30, 48, 24]} />
    </mesh>
  )
}

/** A glass platform with an animated, distance-faded coordinate field and a luminous rim. */
export function Platform({ env, centre, size, gridVisibility, quality }: { env: EnvironmentSpec; centre: THREE.Vector3; size: number; gridVisibility: number; quality: QualitySettings }) {
  const radius = size * 7
  const grid = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(env.grid.color) },
          uCell: { value: env.grid.cell },
          uStrength: { value: env.grid.strength },
          uPulse: { value: env.grid.pulse },
          uCentre: { value: new THREE.Vector2(centre.x, centre.z) },
          uRadius: { value: radius },
          uFade: { value: 0.12 / size },
        },
        vertexShader: /* glsl */ `
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform vec3 uColor; uniform float uCell; uniform float uStrength; uniform float uPulse;
          uniform vec2 uCentre; uniform float uRadius; uniform float uFade;
          varying vec3 vWorld;
          float lines(vec2 p, float cell, float w) {
            vec2 g = abs(fract(p / cell) - 0.5);
            vec2 aa = fwidth(p / cell);
            vec2 l = 1.0 - smoothstep(vec2(w) - aa, vec2(w) + aa, 0.5 - g);
            return max(l.x, l.y);
          }
          void main() {
            vec2 p = vWorld.xz;
            float fine = lines(p, uCell, 0.012);
            float major = lines(p, uCell * 5.0, 0.008);
            float d = length(p - uCentre);
            float fade = exp(-d * uFade * 3.0);
            float pulse = 1.0 + uPulse * 0.35 * sin(uTime * 0.6 - d * 0.6);
            float rim = smoothstep(uRadius * 0.93, uRadius * 0.985, d) * (1.0 - smoothstep(uRadius * 0.985, uRadius, d));
            float a = (fine * 0.45 + major * 0.9) * fade * uStrength * pulse + rim * 0.1 * fade;
            gl_FragColor = vec4(uColor * a, a);
          }`,
      }),
    [env, centre.x, centre.z, radius, size],
  )
  useFrame(({ clock }) => {
    grid.uniforms.uTime.value = clock.elapsedTime
    grid.uniforms.uStrength.value = env.grid.strength * (0.6 + gridVisibility) * 2.2
  })
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[centre.x, -0.001, centre.z]} receiveShadow>
        <circleGeometry args={[radius, 96]} />
        {quality.materials === 'simplified' ? (
          <meshStandardMaterial color={env.platform.color} roughness={env.platform.roughness} metalness={env.platform.metalness} />
        ) : (
          <meshPhysicalMaterial
            color={env.platform.color}
            roughness={env.platform.roughness}
            metalness={env.platform.metalness}
            clearcoat={env.platform.clearcoat}
            clearcoatRoughness={0.35}
            envMapIntensity={quality.reflections ? 0.18 : 0}
          />
        )}
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[centre.x, 0.0015, centre.z]} material={grid} renderOrder={1}>
        <circleGeometry args={[radius, 96]} />
      </mesh>
    </group>
  )
}

/** Thin luminous world axes at the origin: x to the right, y up (decoration and orientation). */
export function FloatingAxes({ size, alpha }: { size: number; alpha: number }) {
  const x = useLabel('axis:x', 'x', '#9fc4ff', 'note')
  const y = useLabel('axis:y', 'y', '#9fc4ff', 'note')
  const L = size * 1.25
  useFrame(() => {
    x.anchor.set(L * 0.62 + size * 0.02, 0.02, size * 0.45)
    y.anchor.set(-size * 0.42, L * 0.62, size * 0.45)
    x.visible = y.visible = alpha > 0.05
    x.alpha = y.alpha = alpha * 0.8
  })
  const r = size * 0.0018
  return (
    <group>
      <mesh position={[L / 2 - size * 0.4, 0.004, size * 0.45]} rotation-z={-Math.PI / 2}>
        <cylinderGeometry args={[r, r, L + size * 0.8, 6]} />
        <meshBasicMaterial color="#9fc4ff" transparent opacity={0.35 * alpha} depthWrite={false} />
      </mesh>
      <mesh position={[-size * 0.4, (L * 0.6) / 2, size * 0.45]}>
        <cylinderGeometry args={[r, r, L * 0.6, 6]} />
        <meshBasicMaterial color="#9fc4ff" transparent opacity={0.35 * alpha} depthWrite={false} />
      </mesh>
    </group>
  )
}

/** Large, faint geometric rings floating behind the experiment, turning very slowly. */
export function ReferenceRings({ centre, size, color }: { centre: THREE.Vector3; size: number; color: string }) {
  const g = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (g.current) g.current.rotation.y += dt * 0.03
  })
  return (
    <group ref={g} position={[centre.x, centre.y + size * 1.2, centre.z - size * 5.5]}>
      {[1.6, 2.3, 3.1].map((r, i) => (
        <mesh key={r} rotation={[Math.PI / 2.3 + i * 0.25, i * 0.6, 0]}>
          <torusGeometry args={[size * r, size * 0.004, 8, 160]} />
          <meshBasicMaterial color={color} transparent opacity={0.05 - i * 0.012} depthWrite={false} fog={false} />
        </mesh>
      ))}
    </group>
  )
}

/** The energy field's drifting streams: slow flowing dashes along curves (explanatory graphics, not a field measurement). */
export function EnergyStreams({ centre, size, color }: { centre: THREE.Vector3; size: number; color: string }) {
  const lines = useMemo(() => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: /* glsl */ `
        attribute float aU; varying float vU;
        void main() { vU = aU; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor; varying float vU;
        void main() {
          float dash = smoothstep(0.55, 1.0, sin((vU * 40.0 - uTime * 1.2) * 3.14159));
          float edge = sin(vU * 3.14159);
          gl_FragColor = vec4(uColor * 1.4, dash * edge * 0.55);
        }`,
    })
    const out: THREE.Line[] = []
    for (let k = 0; k < 9; k++) {
      const pts: THREE.Vector3[] = []
      const y0 = (k / 8) * size * 1.6
      for (let i = 0; i <= 8; i++) {
        const u = i / 8
        pts.push(new THREE.Vector3(centre.x - size * 3 + u * size * 6, y0 + Math.sin(u * 6 + k) * size * 0.15, centre.z - size * (1.6 + 0.2 * (k % 3))))
      }
      const curve = new THREE.CatmullRomCurve3(pts)
      const ps = curve.getPoints(160)
      const g = new THREE.BufferGeometry().setFromPoints(ps)
      g.setAttribute('aU', new THREE.BufferAttribute(new Float32Array(ps.map((_, i) => i / (ps.length - 1))), 1))
      out.push(new THREE.Line(g, mat))
    }
    return { out, mat }
  }, [centre, size, color])
  useFrame(({ clock }) => {
    lines.mat.uniforms.uTime.value = clock.elapsedTime
  })
  return (
    <group>
      {lines.out.map((l, i) => (
        <primitive key={i} object={l} />
      ))}
    </group>
  )
}

/** The key light, aimed at the scene's centre (a directional light points at its target). */
function KeyLight({ position, target, mapSize, intensity, color }: { position: [number, number, number]; target: THREE.Vector3; mapSize: number; intensity: number; color: string }) {
  const light = useMemo(() => {
    const l = new THREE.DirectionalLight('#ffffff', 2)
    l.castShadow = true
    l.shadow.bias = -0.0004
    l.shadow.radius = 6
    l.shadow.blurSamples = 12
    l.shadow.mapSize.set(mapSize, mapSize)
    return l
  }, [mapSize])
  const span = Math.max(Math.abs(position[1] - target.y), 1)
  light.position.set(...position)
  light.intensity = intensity
  light.color.set(color)
  light.target.position.copy(target)
  const cam = light.shadow.camera
  cam.left = -span
  cam.right = span
  cam.top = span
  cam.bottom = -span
  cam.far = span * 6
  cam.updateProjectionMatrix()
  return (
    <>
      <primitive object={light} />
      <primitive object={light.target} />
    </>
  )
}

export function LightingRig({ env, size, centre, quality, envIntensity }: { env: EnvironmentSpec; size: number; centre: THREE.Vector3; quality: QualitySettings; envIntensity: number }) {
  const s = size
  const warm = env.warm ? '#ffe2c0' : '#ffffff'
  return (
    <>
      <ambientLight intensity={0.18} color={env.warm ? '#ffd9b0' : '#c9d8ff'} />
      <hemisphereLight args={[env.warm ? '#ffe7c7' : '#b8c6dc', env.platform.color, 0.32]} />
      <KeyLight position={[centre.x - 0.8 * s, centre.y + 1.5 * s, centre.z + 1.1 * s]} target={centre} mapSize={quality.shadowMapSize} intensity={env.keyLight} color={warm} />
      <directionalLight position={[centre.x + 1.2 * s, centre.y + 0.4 * s, centre.z + 0.8 * s]} intensity={env.fill} color={env.warm ? '#ffe9d2' : '#dfe8ff'} />
      <directionalLight position={[centre.x, centre.y + 0.6 * s, centre.z - 1.4 * s]} intensity={env.rim.intensity} color={env.rim.color} />
      {/* a real studio photograph (CC0) as the reflection backdrop, with the rig's own light panels on top */}
      <Suspense fallback={null}>
        <StudioEnvironment env={env} warm={warm} intensity={env.envIntensity * envIntensity * (quality.hdri ? 0.42 : 1)} hdri={quality.hdri} />
      </Suspense>
    </>
  )
}

export const STUDIO_HDRI = '/hdri/studio_small_09_1k.hdr'

function StudioEnvironment({ env, warm, intensity, hdri }: { env: EnvironmentSpec; warm: string; intensity: number; hdri: boolean }) {
  return (
    <>
      <DreiEnvironment resolution={256} frames={1} environmentIntensity={intensity} files={hdri ? STUDIO_HDRI : undefined}>
        <Lightformer form="rect" intensity={1.1} position={[0, 5, -2]} scale={[10, 2, 1]} color={warm} />
        <Lightformer form="rect" intensity={0.6} position={[-5, 2, 1]} rotation-y={Math.PI / 2} scale={[8, 1.5, 1]} />
        <Lightformer form="rect" intensity={0.4} position={[5, 1, 2]} rotation-y={-Math.PI / 2} scale={[8, 1, 1]} color={env.rim.color} />
        <Lightformer form="ring" intensity={0.3} position={[0, 3, 6]} scale={3} />
      </DreiEnvironment>
    </>
  )
}
