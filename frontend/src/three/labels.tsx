// Labels as crisp HTML over the canvas, laid out every frame: each one is projected to the
// screen, nudged so none overlap, and given a leader line when it had to move from its anchor.
// Physics components only say where a label points and what it says.

import { useFrame, useThree } from '@react-three/fiber'
import { createContext, useContext, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { LABEL } from './visualConfig'

export interface LabelEntry {
  id: string
  text: string
  color: string
  anchor: THREE.Vector3
  visible: boolean
  alpha: number
  kind: 'force' | 'equation' | 'note' | 'physical' | 'panel' | 'component'
  html?: string // rich content (value + caption, or a typeset equation): rendered instead of text
  el?: HTMLDivElement
  leader?: SVGLineElement
}

export interface LabelRegistry {
  entries: Map<string, LabelEntry>
  host: { div: HTMLDivElement | null; svg: SVGSVGElement | null }
}

export const LabelContext = createContext<LabelRegistry | null>(null)

export function createLabelRegistry(): LabelRegistry {
  return { entries: new Map(), host: { div: null, svg: null } }
}

/** Register a label; the caller updates anchor, visible, alpha (and text) every frame. */
export function useLabel(id: string, text: string, color: string, kind: LabelEntry['kind'] = 'force'): LabelEntry {
  const reg = useContext(LabelContext)!
  const entry = useMemo<LabelEntry>(() => ({ id, text, color, kind, anchor: new THREE.Vector3(), visible: false, alpha: 0 }), [id, text, color, kind])
  useEffect(() => {
    reg.entries.set(id, entry)
    return () => {
      entry.el?.remove()
      entry.leader?.remove()
      reg.entries.delete(id)
    }
  }, [reg, id, entry])
  return entry
}

const tmp = new THREE.Vector3()

/** Inside the Canvas: projects, lays out and draws every label each frame (no React re-render). */
export function LabelProjector() {
  const reg = useContext(LabelContext)!
  const { camera, size } = useThree()
  useFrame(() => {
    const { div, svg } = reg.host
    if (!div || !svg) return
    const items: { e: LabelEntry; ax: number; ay: number; x: number; y: number; w: number; h: number }[] = []
    for (const e of reg.entries.values()) {
      if (!e.el) {
        e.el = document.createElement('div')
        e.el.className = `lbl lbl-${e.kind}`
        div.appendChild(e.el)
        e.leader = document.createElementNS('http://www.w3.org/2000/svg', 'line')
        svg.appendChild(e.leader)
      }
      if (e.html !== undefined) {
        if (e.el.dataset.html !== e.html) {
          e.el.innerHTML = e.html
          e.el.dataset.html = e.html
        }
      } else if (e.el.textContent !== e.text) e.el.textContent = e.text
      e.el.style.color = e.color
      e.leader!.setAttribute('stroke', e.color)
      tmp.copy(e.anchor).project(camera)
      const behind = tmp.z > 1
      if (!e.visible || e.alpha <= 0.01 || behind) {
        e.el.style.opacity = '0'
        e.leader!.setAttribute('opacity', '0')
        continue
      }
      const ax = (tmp.x * 0.5 + 0.5) * size.width
      const ay = (-tmp.y * 0.5 + 0.5) * size.height
      // an anchor outside the view hides its label (rather than pinning it to the edge, away from what it labels)
      if (ax < -24 || ax > size.width + 24 || ay < -24 || ay > size.height + 24) {
        e.el.style.opacity = '0'
        e.leader!.setAttribute('opacity', '0')
        continue
      }
      const w = e.el.offsetWidth
      const h = e.el.offsetHeight
      items.push({ e, ax, ay, x: ax + LABEL.pad, y: ay - h / 2, w, h })
    }
    // Greedy layout: top to bottom, push a label down past any it overlaps.
    items.sort((a, b) => a.ay - b.ay)
    const placed: typeof items = []
    for (const it of items) {
      for (let k = 0; k < 6; k++) {
        const hit = placed.find((p) => it.x < p.x + p.w + 4 && it.x + it.w + 4 > p.x && it.y < p.y + p.h + 2 && it.y + it.h + 2 > p.y)
        if (!hit) break
        it.y = hit.y + hit.h + 3
      }
      it.x = Math.min(Math.max(it.x, 4), size.width - it.w - 4)
      it.y = Math.min(Math.max(it.y, 4), size.height - it.h - 4)
      placed.push(it)
      const el = it.e.el!
      el.style.opacity = String(it.e.alpha)
      el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px)`
      const cx = it.x
      const cy = it.y + it.h / 2
      const moved = it.e.kind === 'panel' || Math.hypot(cx - LABEL.pad - it.ax, cy - it.ay) > LABEL.leaderAfterPx
      const l = it.e.leader!
      l.setAttribute('opacity', moved ? String(0.7 * it.e.alpha) : '0')
      l.setAttribute('x1', it.ax.toFixed(1))
      l.setAttribute('y1', it.ay.toFixed(1))
      l.setAttribute('x2', cx.toFixed(1))
      l.setAttribute('y2', cy.toFixed(1))
    }
  })
  return null
}

/** Outside the Canvas: the layers the projector draws into. */
export function LabelLayer({ registry }: { registry: LabelRegistry }) {
  return (
    <>
      <svg className="lbl-leaders" ref={(el) => void (registry.host.svg = el)} aria-hidden />
      <div className="lbl-layer" ref={(el) => void (registry.host.div = el)} aria-hidden />
    </>
  )
}
