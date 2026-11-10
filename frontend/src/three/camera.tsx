// The camera director: named, eased views driven by the lesson. The moment the student drags,
// it hands over control and stays out of the way until they give it back.

import { CameraControls } from '@react-three/drei'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { SceneGraph } from '../scene/SceneGraph'
import type { CameraCommand, Poses } from './view'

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
  return { centre: lo.clone().add(hi).multiplyScalar(0.5), size: Math.max(hi.x - lo.x, hi.y - lo.y, 0.5) }
}

export function viewFor(cmd: CameraCommand, scene: SceneGraph, poses: Poses, fov: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const { centre, size } = sceneSize(scene)
  const fit = size / (2 * Math.tan((fov * Math.PI) / 360))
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

export function CameraDirector({ scene, poses, command, driving, onUserTookOver }: Props) {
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

  useEffect(() => {
    const c = ref.current
    if (!c || !command || !drivingRef.current) return
    const cam = c.camera as THREE.PerspectiveCamera
    const { pos, target } = viewFor(command, scene, poses, cam.fov ?? 35)
    c.smoothTime = Math.min(Math.max(command.duration * 0.3, 0.2), 1.0)
    void c.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, true)
  }, [command, scene, poses])

  // start framed on the whole scene (once per family: moving a slider mustn't yank the camera)
  const framed = useRef<string | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c || framed.current === scene.family) return
    framed.current = scene.family
    const cam = c.camera as THREE.PerspectiveCamera
    const { pos, target } = viewFor({ view: 'overview', target: null, duration: 0, nonce: 0 }, scene, poses, cam.fov ?? 35)
    void c.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, false)
  }, [scene, poses])

  return <CameraControls ref={ref} makeDefault minDistance={0.2} maxDistance={200} dollyToCursor />
}
