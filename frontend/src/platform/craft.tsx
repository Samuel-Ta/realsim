// The website's craft layer: inertial scrolling, a cursor that responds to what it's over, magnetic
// buttons, film grain and the curtain transition into a lab. Presentation only, and all of it steps
// aside for touch screens and for anyone who prefers reduced motion.

import gsap from 'gsap'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react'

import { finePointer, reduced } from './craftHooks'


/** A two-part cursor (dot and trailing ring) that swells over anything clickable. Fine pointers only. */
export function Cursor({ scope }: { scope: RefObject<HTMLElement | null> }) {
  const dot = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const [on] = useState(() => finePointer() && !reduced())
  useEffect(() => {
    const el = scope.current
    if (!on || !el) return
    el.classList.add('has-cursor')
    const pos = { x: innerWidth / 2, y: innerHeight / 2 }
    const lag = { x: pos.x, y: pos.y }
    let raf = 0
    const move = (e: PointerEvent) => {
      pos.x = e.clientX
      pos.y = e.clientY
      const t = (e.target as HTMLElement).closest('a, button, input, [role="radio"], .sim-card, .subject')
      ring.current?.classList.toggle('hover', !!t)
      ring.current?.classList.toggle('text', !!(e.target as HTMLElement).closest('input'))
    }
    const down = () => ring.current?.classList.add('down')
    const up = () => ring.current?.classList.remove('down')
    const loop = () => {
      lag.x += (pos.x - lag.x) * 0.16
      lag.y += (pos.y - lag.y) * 0.16
      if (dot.current) dot.current.style.transform = `translate(${pos.x}px, ${pos.y}px)`
      if (ring.current) ring.current.style.transform = `translate(${lag.x}px, ${lag.y}px)`
      raf = requestAnimationFrame(loop)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointerup', up)
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      el.classList.remove('has-cursor')
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointerup', up)
    }
  }, [on, scope])
  if (!on) return null
  return (
    <>
      <div className="cursor-ring" ref={ring} aria-hidden>
        <span />
      </div>
      <div className="cursor-dot" ref={dot} aria-hidden />
    </>
  )
}

/** Animated film grain over the page (a tiny SVG noise tile, moved a few pixels each frame step). */
export function Grain() {
  return <div className="grain" aria-hidden />
}

export interface CurtainHandle {
  play: (label: string, atCover: () => void) => void
}

/** The transition into a lab: a cobalt curtain rises, names the lab, and lifts away to reveal it. */
export const Curtain = forwardRef<CurtainHandle>(function Curtain(_, ref) {
  const panel = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLSpanElement>(null)
  useImperativeHandle(ref, () => ({
    play: (label, atCover) => {
      if (reduced() || !panel.current || !text.current) {
        atCover()
        return
      }
      text.current.textContent = label
      gsap
        .timeline()
        .set(panel.current, { display: 'grid', clipPath: 'inset(100% 0 0 0)' })
        .set(text.current, { yPercent: 120, opacity: 0 })
        .to(panel.current, { clipPath: 'inset(0% 0 0 0)', duration: 0.6, ease: 'power4.inOut' })
        .to(text.current, { yPercent: 0, opacity: 1, duration: 0.5, ease: 'power3.out' }, '-=0.2')
        .add(atCover)
        .to(text.current, { yPercent: -120, opacity: 0, duration: 0.4, ease: 'power3.out' }, '+=0.35')
        .to(panel.current, { clipPath: 'inset(0 0 100% 0)', duration: 0.7, ease: 'power4.inOut' }, '-=0.15')
        .set(panel.current, { display: 'none' })
    },
  }))
  return (
    <div className="curtain" ref={panel} aria-hidden>
      <span ref={text} />
    </div>
  )
})
