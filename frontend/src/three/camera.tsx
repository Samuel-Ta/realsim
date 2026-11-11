// The camera director: named, eased views driven by the lesson. The moment the student drags,
// it hands over control and stays out of the way until they give it back.

import { CameraControls } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { SceneGraph } from '../scene/SceneGraph'
import { stateAt } from '../scene/timeline'
import type { Clock } from './clock'
import { CAMERA, CAMERA_CUES } from './config/rendering'
import { centroid, type CameraCommand, type Poses } from './view'

interface Props {
  scene: SceneGraph
  poses: Poses
  command: CameraCommand | null
  driving: boolean // false once the student has taken over
  onUserTookOver: () => void
}

const v = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2])

export function sceneSize(scene: SceneGraph) {
  const [b0, b1] = scene.visual.bounds
  const lo = v(b0)
  const hi = v(b1)
  const size = Math.max(hi.x - lo.x, hi.y - lo.y, 0.5)
  // `size` frames the camera and the environment; `detail` sizes arrows, labels and effects
  return { centre: lo.clone().add(hi).multiplyScalar(0.5), size, detail: scene.visual.detail_scale ?? size }
}

/** `scale` pulls every view back so the scene fits the part of the screen the panels leave free. */
export function viewFor(cmd: CameraCommand, scene: SceneGraph, poses: Poses, fov: number, scale = 1): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const { centre, size } = sceneSize(scene)
  const fit = (size / (2 * Math.tan((fov * Math.PI) / 360))) * scale
  const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize()
  const bodyPos = (id: string | null) => {
    if (!id) return null
    const p = poses.bodies.get(id)
    if (p) return p.p.clone()
    const o = scene.physical.objects.find((x) => x.id === id)
    return o ? v(o.position) : null
  }
  const target = (() => {
    const id = cmd.target
    if (!id) return null
    const f = scene.physical.forces.find((x) => x.id === id)
    if (f) {
      const base = bodyPos(f.body) ?? centre
      const d = scene.visual.forces.find((x) => x.force_id === id)?.length ?? 0
      return base.add(v(f.offset)).add(v(f.vector).normalize().multiplyScalar(d * 0.4))
    }
    const c = scene.physical.constraints.find((x) => x.id === id)
    if (c && c.point) {
      const owner = c.bodies[0]
      const now = bodyPos(owner)
      const start = scene.physical.objects.find((o) => o.id === owner)
      return now && start ? v(c.point).add(now.sub(v(start.position))) : v(c.point)
    }
    return bodyPos(id)
  })()
  switch (cmd.view) {
    case 'object_focus':
      return { target: target ?? centre, pos: (target ?? centre).clone().add(dir(-0.3, 0.25, 1).multiplyScalar(fit * 0.5)) }
    case 'force_focus':
      return { target: target ?? centre, pos: (target ?? centre).clone().add(dir(0.15, 0.12, 1).multiplyScalar(fit * 0.5)) }
    case 'contact_focus':
      return { target: target ?? centre, pos: (target ?? centre).clone().add(dir(0.05, 0.1, 1).multiplyScalar(fit * 0.32)) }
    case 'top_view':
      return { target: centre, pos: centre.clone().add(dir(0, 1, 0.02).multiplyScalar(fit * 1.3)) }
    case 'side_view':
      return { target: centre, pos: centre.clone().add(dir(0, 0, 1).multiplyScalar(fit * 1.25)) }
    case 'diagram_view':
      return { target: target ?? centre, pos: (target ?? centre).clone().add(dir(0, 0.05, 1).multiplyScalar(fit * 0.6)) }
    default:
      return { target: centre, pos: centre.clone().add(dir(-0.32, 0.26, 1).multiplyScalar(fit * 1.05)) }
  }
}

export interface EventCue {
  type: string
  nonce: number
}

/**
 * The cinematic camera. Lesson commands set named views (with an establishing move for the
 * overview). While the motion plays it tracks the body with a little look-ahead; during a
 * decomposition it orbits slowly; at a simulation event it reframes. Any drag by the student
 * hands control over until they give it back. Presentation only: it reads poses, never writes them.
 */
export function CameraDirector({
  scene,
  poses,
  command,
  driving,
  onUserTookOver,
  cinematic = false,
  clock,
  decomposeStart = null,
  cue = null,
  focus,
  frameScale = 1,
}: Props & { cinematic?: boolean; clock?: Clock; decomposeStart?: number | null; cue?: EventCue | null; focus?: THREE.Vector3; frameScale?: number }) {
  const scaleRef = useRef(frameScale)
  scaleRef.current = frameScale
  const ref = useRef<CameraControls>(null)
  const drivingRef = useRef(driving)
  drivingRef.current = driving

  // the student grabbing the camera always wins
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const take = () => onUserTookOver()
    c.addEventListener('controlstart', take)
    return () => c.removeEventListener('controlstart', take)
  }, [onUserTookOver])

  const lastView = useRef<{ view: CameraCommand['view']; target: string | null }>({ view: 'overview', target: null })

  useEffect(() => {
    const c = ref.current
    if (!c || !command || !drivingRef.current) return
    const cam = c.camera as THREE.PerspectiveCamera
    const { pos, target } = viewFor(command, scene, poses, cam.fov ?? CAMERA.fov, scaleRef.current)
    lastView.current = { view: command.view, target: command.target }
    if (cinematic && command.view === 'overview' && command.nonce > 0) {
      // establishing shot: start wide and high, then settle into the overview
      const { size } = sceneSize(scene)
      void c.setLookAt(pos.x + size * 0.6, pos.y + size * 0.9, pos.z + size * 1.4, target.x, target.y, target.z, false)
      c.smoothTime = 0.9
    } else {
      c.smoothTime = Math.min(Math.max(command.duration * 0.3, 0.2), 1.0)
    }
    void c.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, true)
  }, [command, scene, poses, cinematic])

  // a simulation event reframes the shot (wide, medium or macro), as a presentation cue
  useEffect(() => {
    const c = ref.current
    if (!c || !cue || !cinematic || !drivingRef.current) return
    const plan = CAMERA_CUES[cue.type]
    if (!plan) return
    const view: CameraCommand['view'] = plan.framing === 'wide' ? 'overview' : plan.framing === 'macro' ? 'contact_focus' : 'object_focus'
    const contact = scene.physical.constraints.find((x) => x.type === 'contact')?.id ?? null
    const { pos, target } = viewFor({ view, target: plan.framing === 'macro' ? contact : 'body', duration: plan.seconds, nonce: cue.nonce }, scene, poses, CAMERA.fov, scaleRef.current)
    c.smoothTime = plan.seconds * 0.4
    void c.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, true)
  }, [cue, cinematic, scene, poses])

  // start framed on the whole scene (once per family: moving a slider mustn't yank the camera)
  const framed = useRef<string | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c || framed.current === scene.family) return
    framed.current = scene.family
    const cam = c.camera as THREE.PerspectiveCamera
    const { pos, target } = viewFor({ view: 'overview', target: null, duration: 0, nonce: 0 }, scene, poses, cam.fov ?? CAMERA.fov, scaleRef.current)
    void c.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, false)
  }, [scene, poses])

  const tmp = useMemo(() => ({ t: new THREE.Vector3(), p: new THREE.Vector3(), off: new THREE.Vector3(), c: new THREE.Vector3() }), [])
  const movers = useMemo(() => scene.physical.objects.filter((o) => o.dynamic).map((o) => o.id), [scene])
  useFrame((_, dt) => {
    const c = ref.current
    if (!c) return
    // the focus point (for depth of field): what the shot is about
    if (focus) {
      if (centroid(poses, movers, tmp.c)) focus.lerp(tmp.c, 1 - Math.exp(-dt * 4))
    }
    if (!cinematic || !drivingRef.current) return
    if (decomposeStart !== null && performance.now() - decomposeStart < 2800) {
      c.rotate(CAMERA.orbitSpeed * dt, 0, false) // a slow orbit shows the construction in depth
      return
    }
    const tl = scene.timeline
    if (clock?.playing && tl) {
      // track the moving body, leading it slightly so its destination stays in view
      // (with several bodies, their middle)
      const bodies = stateAt(tl, clock.t).bodies
      const ids = movers.filter((id) => bodies[id])
      if (!ids.length) return
      tmp.t.set(0, 0, 0)
      for (const id of ids) {
        const st = bodies[id]
        tmp.t.x += st.p[0] + st.v[0] * CAMERA.lookAhead
        tmp.t.y += st.p[1] + st.v[1] * CAMERA.lookAhead
        tmp.t.z += st.p[2]
      }
      tmp.t.multiplyScalar(1 / ids.length)
      if (ids.length > 1) {
        // a medium shot that keeps the whole group in frame (the scene box can be much bigger than the bodies)
        let spread = 0
        for (const id of ids) {
          const p = bodies[id].p
          spread = Math.max(spread, Math.hypot(p[0] - tmp.t.x, p[1] - tmp.t.y, p[2] - tmp.t.z))
        }
        const cam = c.camera as THREE.PerspectiveCamera
        const { detail } = sceneSize(scene)
        const want = (Math.max(spread * 2.6, detail * 2.2) / (2 * Math.tan(((cam.fov ?? CAMERA.fov) * Math.PI) / 360))) * scaleRef.current
        c.getTarget(tmp.c)
        c.getPosition(tmp.off)
        tmp.off.sub(tmp.c)
        const dist = tmp.off.length()
        const k = 1 - Math.exp(-dt * CAMERA.trackDamping * 0.6)
        tmp.c.lerp(tmp.t, 1 - Math.exp(-dt * CAMERA.trackDamping))
        tmp.off.setLength(dist + (want - dist) * k)
        void c.setLookAt(tmp.c.x + tmp.off.x, tmp.c.y + tmp.off.y, tmp.c.z + tmp.off.z, tmp.c.x, tmp.c.y, tmp.c.z, false)
        return
      }
      c.getTarget(tmp.p)
      const k = 1 - Math.exp(-dt * CAMERA.trackDamping)
      tmp.p.lerp(tmp.t, k)
      c.getPosition(tmp.off)
      const cur = new THREE.Vector3()
      c.getTarget(cur)
      tmp.off.sub(cur)
      void c.setLookAt(tmp.p.x + tmp.off.x, tmp.p.y + tmp.off.y, tmp.p.z + tmp.off.z, tmp.p.x, tmp.p.y, tmp.p.z, false)
    }
  })

  return <CameraControls ref={ref} makeDefault minDistance={0.2} maxDistance={200} dollyToCursor />
}
