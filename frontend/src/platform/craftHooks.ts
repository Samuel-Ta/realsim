// Hooks for the craft layer (see craft.tsx): inertial scrolling and magnetic buttons.

import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { useEffect, type RefObject } from 'react'

export const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
export const finePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches

/** Inertial scrolling inside a scroll container, kept in step with ScrollTrigger. */
export function useSmoothScroll(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current
    if (!el || reduced()) return
    const lenis = new Lenis({ wrapper: el, content: el, lerp: 0.085, smoothWheel: true, anchors: true })
    lenis.on('scroll', ScrollTrigger.update)
    const tick = (t: number) => lenis.raf(t * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)
    return () => {
      gsap.ticker.remove(tick)
      lenis.destroy()
    }
  }, [root])
}

/** Buttons marked .magnetic lean towards the pointer when it comes close. */
export function useMagnetic(scope: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = scope.current
    if (!el || !finePointer() || reduced()) return
    const move = (e: PointerEvent) => {
      for (const b of Array.from(el.querySelectorAll<HTMLElement>('.magnetic'))) {
        const r = b.getBoundingClientRect()
        const cx = r.left + r.width / 2
        const cy = r.top + r.height / 2
        const dx = e.clientX - cx
        const dy = e.clientY - cy
        const near = Math.abs(dx) < r.width / 2 + 40 && Math.abs(dy) < r.height / 2 + 30
        gsap.to(b, { x: near ? dx * 0.28 : 0, y: near ? dy * 0.35 : 0, duration: 0.6, ease: 'power3.out' })
      }
    }
    el.addEventListener('pointermove', move)
    return () => el.removeEventListener('pointermove', move)
  }, [scope])
}

