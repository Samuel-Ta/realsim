// Dr. Toby, drawn in 2D: a Russian Blue cat scientist in a white lab coat and gold glasses, as an SVG rig.
// He lip-syncs to his voice with six drawn mouth shapes (the classic cartoon set: rest, closed, "ee", "ah",
// "oh", "oo"), picked from the letter being spoken and opened by the voice's loudness (teaching/speech.ts).
// He breathes, blinks, flicks his ears, waves his tail, nods on stressed words and lifts his pencil when a
// new phrase starts. Presentation only: nothing here touches physics.

import { useEffect, useId, useRef } from 'react'
import { mouth as voice } from '../teaching/speech'
import './Toby2D.css'

type MouthId = 'X' | 'B' | 'C' | 'D' | 'E' | 'F'
const MOUTHS: MouthId[] = ['X', 'B', 'C', 'D', 'E', 'F']

/** Which drawn mouth fits an opening (0 to 1) and a rounding (0 to 1). */
function mouthFor(open: number, round: number, talking: boolean): MouthId {
  if (open < 0.1) return talking ? 'B' : 'X'
  if (round >= 0.6 && open < 0.55) return 'F'
  if (round >= 0.45) return 'E'
  if (open >= 0.55) return 'D'
  return 'C'
}

interface Pose {
  arm: number // degrees the pencil arm is lifted (0 = at his side)
  head: number // head tilt, degrees
  nod: number // head drop, px
  brow: number // brows raised, px
  earL: number
  earR: number
  lid: number // 0 open, 1 shut
  gazeX: number
  gazeY: number
}

/**
 * Dr. Toby. He talks whenever his voice is playing (speech.ts); `chatter` makes him talk without audio
 * (a muted showreel caption, say); `listening` turns his eyes to a question being typed beside him. `crop="head"` frames just his face, for avatars.
 */
export function Toby2D({ chatter = false, listening = false, crop = 'full', className, title = 'Dr. Toby' }: { chatter?: boolean; listening?: boolean; crop?: 'full' | 'head'; className?: string; title?: string }) {
  const uid = useId().replace(/:/g, '')
  const id = (s: string) => `${s}-${uid}`
  const root = useRef<SVGSVGElement>(null)
  const chatterRef = useRef(chatter)
  chatterRef.current = chatter
  const listeningRef = useRef(listening)
  listeningRef.current = listening

  useEffect(() => {
    const svg = root.current
    if (!svg) return
    const q = <T extends Element>(s: string) => svg.querySelector<T>(`[data-part="${s}"]`)!
    const parts = {
      head: q<SVGGElement>('head'),
      body: q<SVGGElement>('body'),
      arm: q<SVGGElement>('arm'),
      tail: q<SVGGElement>('tail'),
      earL: q<SVGGElement>('earL'),
      earR: q<SVGGElement>('earR'),
      irisL: q<SVGGElement>('irisL'),
      irisR: q<SVGGElement>('irisR'),
      lidL: q<SVGRectElement>('lidL'),
      lidR: q<SVGRectElement>('lidR'),
      browL: q<SVGPathElement>('browL'),
      browR: q<SVGPathElement>('browR'),
      mouths: Object.fromEntries(MOUTHS.map((m) => [m, q<SVGGElement>(`m${m}`)])) as Record<MouthId, SVGGElement>,
    }
    const pose: Pose = { arm: 0, head: 0, nod: 0, brow: 0, earL: 0, earR: 0, lid: 0, gazeX: 0, gazeY: 0 }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    // blinks, ear flicks and pencil gestures are short moves timed by the clock (not by frames), so they
    // play at the right speed however slow the page is running
    type Move = { kind: 'blink' | 'earL' | 'earR' | 'gesture'; t0: number; lift: number }
    let moves: Move[] = []
    let nextBlink = 1.2
    let nextFlick = 2.5
    const backOut = (x: number) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2
    const smooth = (x: number) => x * x * (3 - 2 * x)
    const gesture = (t: number) => {
      if (reduced || moves.some((m) => m.kind === 'gesture')) return
      moves.push({ kind: 'gesture', t0: t, lift: 110 + Math.random() * 35 })
    }
    /** Apply the moves in progress at time t (seconds) to the pose. */
    const applyMoves = (t: number) => {
      pose.lid = 0
      pose.earL = 0
      pose.earR = 0
      pose.arm = 0
      pose.brow = 0
      moves = moves.filter((m) => {
        const e = t - m.t0
        if (m.kind === 'blink') {
          if (e > 0.18) return false
          pose.lid = Math.max(pose.lid, e < 0.07 ? e / 0.07 : 1 - (e - 0.07) / 0.11)
        } else if (m.kind === 'earL' || m.kind === 'earR') {
          if (e > 0.6) return false
          const dir = m.kind === 'earL' ? -1 : 1
          const v = e < 0.08 ? e / 0.08 : Math.exp(-(e - 0.08) * 9) * Math.cos((e - 0.08) * 26)
          pose[m.kind] = 14 * dir * v
        } else {
          if (e > 2.25) return false
          let a = 0
          if (e < 0.45) a = m.lift * backOut(e / 0.45)
          else if (e < 1.6) a = m.lift - 6 + 6 * Math.cos((e - 0.45) * 8)
          else a = m.lift * (1 - smooth(Math.min(1, (e - 1.6) / 0.6)))
          pose.arm = a
          pose.brow = 4 * Math.min(1, a / m.lift)
        }
        return true
      })
    }

    let raf = 0
    let last = performance.now()
    let shown: MouthId = 'X'
    let shownAt = 0
    let quietFor = 1 // seconds since he last made a sound
    let lastGesture = 0
    let fake = 0 // the stand-in voice's phase (chatter without audio)
    let listen = 0 // eases to 1 while he listens
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const t = now / 1000
      if (!reduced) {
        if (t > nextBlink) {
          moves.push({ kind: 'blink', t0: t, lift: 0 })
          if (Math.random() < 0.2) moves.push({ kind: 'blink', t0: t + 0.26, lift: 0 })
          nextBlink = t + 2.2 + Math.random() * 3.6
        }
        if (t > nextFlick) {
          moves.push({ kind: Math.random() < 0.5 ? 'earL' : 'earR', t0: t, lift: 0 })
          nextFlick = t + 3.5 + Math.random() * 5
        }
      }

      // what his mouth is doing: his real voice, or a stand-in rhythm when he chatters silently
      let open = voice.open
      let round = voice.round
      let talking = voice.active
      if (!talking && chatterRef.current) {
        fake += dt
        const syl = Math.max(0, Math.sin(fake * 11) * 0.6 + Math.sin(fake * 4.3) * 0.5)
        open = fake % 2.2 > 1.8 ? 0 : Math.min(1, syl)
        round = 0.5 + 0.5 * Math.sin(fake * 2.7)
        talking = true
      }
      const loud = talking ? open : 0

      // a new phrase after a pause: sometimes lift the pencil
      if (loud > 0.25) {
        if (quietFor > 0.3 && t - lastGesture > 2.6 && Math.random() < 0.65) {
          lastGesture = t
          gesture(t)
        }
        quietFor = 0
      } else quietFor += dt

      // the mouth: hold each shape a moment so it reads, then switch
      const want = talking ? mouthFor(open, round, true) : 'X'
      if (want !== shown && now - shownAt > 55) {
        parts.mouths[shown].setAttribute('display', 'none')
        parts.mouths[want].removeAttribute('display')
        shown = want
        shownAt = now
      }

      // the body: breathing, a slow sway, nods with the voice
      const breathe = reduced ? 0 : Math.sin(t * 1.7) * 1.2
      const sway = reduced ? 0 : Math.sin(t * 0.6) * 1.6 + (talking ? Math.sin(t * 2.3) * 2 : 0)
      pose.nod += ((talking ? loud * 4 : 0) - pose.nod) * Math.min(1, dt * 10)
      pose.head = sway
      // listening (a student typing a question beside him): eyes on the box, brows up a little
      const lx = listeningRef.current ? -4 : 0
      const ly = listeningRef.current ? 2.5 : 0
      listen += ((listeningRef.current ? 1 : 0) - listen) * Math.min(1, dt * 6)
      if (!reduced) {
        pose.gazeX += (lx + Math.sin(t * 0.37) * (2.2 - 1.6 * listen) + Math.sin(t * 1.3) * 0.8 - pose.gazeX) * Math.min(1, dt * 8)
        pose.gazeY += (ly + Math.sin(t * 0.29) * 1.2 * (1 - listen) - pose.gazeY) * Math.min(1, dt * 8)
      } else {
        pose.gazeX = lx
        pose.gazeY = ly
      }

      applyMoves(t)
      parts.body.setAttribute('transform', `translate(0 ${breathe * 0.5})`)
      parts.head.setAttribute('transform', `translate(0 ${breathe + pose.nod}) rotate(${pose.head} 160 250)`)
      parts.arm.setAttribute('transform', `translate(0 ${breathe * 0.5}) rotate(${pose.arm} 96 292)`)
      parts.tail.setAttribute('transform', `rotate(${reduced ? 0 : Math.sin(t * 1.25) * 7 + Math.sin(t * 0.5) * 3} 238 398)`)
      parts.earL.setAttribute('transform', `rotate(${pose.earL} 110 112)`)
      parts.earR.setAttribute('transform', `rotate(${pose.earR} 210 112)`)
      const g = `translate(${pose.gazeX} ${pose.gazeY})`
      parts.irisL.setAttribute('transform', g)
      parts.irisR.setAttribute('transform', g)
      const lidH = String(48 * pose.lid)
      parts.lidL.setAttribute('height', lidH)
      parts.lidR.setAttribute('height', lidH)
      const b = `translate(0 ${-pose.brow - (talking ? loud * 2 : 0) - listen * 2.5})`
      parts.browL.setAttribute('transform', b)
      parts.browR.setAttribute('transform', b)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <svg ref={root} className={`toby2d ${crop === 'head' ? 'toby2d-head' : ''} ${className ?? ''}`} viewBox={crop === 'head' ? '58 34 204 204' : '0 0 320 400'} role="img" aria-label={title}>
      <title>{title}</title>
      <defs>
        <linearGradient id={id('fur')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9aa8b9" />
          <stop offset="1" stopColor="#7d8c9f" />
        </linearGradient>
        <linearGradient id={id('coat')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e3e7ee" />
        </linearGradient>
        <radialGradient id={id('iris')} cx="0.45" cy="0.4" r="0.6">
          <stop offset="0" stopColor="#c8ec8a" />
          <stop offset="0.65" stopColor="#7fc25a" />
          <stop offset="1" stopColor="#4e8f3c" />
        </radialGradient>
        <linearGradient id={id('gold')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f3d27a" />
          <stop offset="0.5" stopColor="#d1a23c" />
          <stop offset="1" stopColor="#a87a22" />
        </linearGradient>
        <clipPath id={id('eyeL')}>
          <circle cx="122" cy="152" r="22" />
        </clipPath>
        <clipPath id={id('eyeR')}>
          <circle cx="198" cy="152" r="22" />
        </clipPath>
      </defs>

      {/* tail, behind everything */}
      <g data-part="tail">
        <path d="M238 398 C 262 360, 300 340, 296 296 C 293 266, 270 252, 262 268 C 256 280, 276 286, 276 304 C 276 334, 246 352, 226 384 Z" fill={`url(#${id('fur')})`} />
        <path d="M296 296 C 293 266, 270 252, 262 268 C 258 276, 266 282, 272 288 C 282 280, 292 284, 296 296 Z" fill="#5f6d7f" />
      </g>

      {/* the lab coat */}
      <g data-part="body">
        <path d="M60 400 C 58 330, 78 284, 120 268 L 200 268 C 242 284, 262 330, 260 400 Z" fill={`url(#${id('coat')})`} stroke="#c9cfd9" strokeWidth="2" />
        <path d="M132 268 L 160 330 L 188 268 Z" fill="#cfe0f3" />
        <path d="M154 276 L 166 276 L 170 290 L 163 330 L 157 330 L 150 290 Z" fill="#2f4a7a" />
        <path d="M152 270 L 168 270 L 166 280 L 154 280 Z" fill="#26406b" />
        <path d="M120 268 L 160 340 L 140 300 L 128 300 Z" fill="#f2f4f8" stroke="#c9cfd9" strokeWidth="1.5" />
        <path d="M200 268 L 160 340 L 180 300 L 192 300 Z" fill="#f2f4f8" stroke="#c9cfd9" strokeWidth="1.5" />
        <line x1="160" y1="340" x2="160" y2="400" stroke="#c9cfd9" strokeWidth="2" />
        <circle cx="168" cy="356" r="3" fill="#c9cfd9" />
        <circle cx="168" cy="382" r="3" fill="#c9cfd9" />
        <path d="M196 330 L 228 330 L 226 352 L 198 352 Z" fill="#eef1f5" stroke="#c9cfd9" strokeWidth="1.5" />
        <rect x="203" y="314" width="5" height="22" rx="2" fill="#2f4a7a" />
        <rect x="212" y="318" width="5" height="18" rx="2" fill="#c0453a" />
        <rect x="108" y="322" width="44" height="20" rx="4" fill="#ffffff" stroke="#9fb0c4" strokeWidth="1.5" />
        <rect x="108" y="322" width="44" height="6" rx="3" fill="#3b5fd9" />
        <text x="130" y="339" fontFamily="Arial, sans-serif" fontSize="8" fontWeight="700" textAnchor="middle" fill="#2a3442">
          DR. TOBY
        </text>
      </g>

      {/* the head, pivoting at the neck */}
      <g data-part="head">
        <g data-part="earL">
          <path d="M86 128 C 74 92, 72 62, 80 40 C 100 52, 122 72, 134 96 Z" fill={`url(#${id('fur')})`} />
          <path d="M94 116 C 88 92, 87 72, 90 58 C 102 68, 114 82, 122 98 Z" fill="#d6a9b4" />
        </g>
        <g data-part="earR">
          <path d="M234 128 C 246 92, 248 62, 240 40 C 220 52, 198 72, 186 96 Z" fill={`url(#${id('fur')})`} />
          <path d="M226 116 C 232 92, 233 72, 230 58 C 218 68, 206 82, 198 98 Z" fill="#d6a9b4" />
        </g>
        <path
          d="M160 84 C 214 84, 250 112, 252 160 C 253 184, 246 200, 256 214 C 240 214, 236 222, 226 228 C 206 244, 186 250, 160 250 C 134 250, 114 244, 94 228 C 84 222, 80 214, 64 214 C 74 200, 67 184, 68 160 C 70 112, 106 84, 160 84 Z"
          fill={`url(#${id('fur')})`}
        />
        <g stroke="#7a889a" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.6">
          <path d="M150 92 C 152 102, 152 110, 150 118" />
          <path d="M160 90 C 161 102, 161 112, 160 122" />
          <path d="M170 92 C 168 102, 168 110, 170 118" />
        </g>
        <path d="M160 172 C 186 172, 204 186, 204 204 C 204 226, 184 236, 160 236 C 136 236, 116 226, 116 204 C 116 186, 134 172, 160 172 Z" fill="#d9e0e8" />
        <ellipse cx="104" cy="202" rx="12" ry="7" fill="#e7a3b2" opacity="0.35" />
        <ellipse cx="216" cy="202" rx="12" ry="7" fill="#e7a3b2" opacity="0.35" />

        {/* eyes: iris and pupil move together for gaze; a lid drops for blinks */}
        <circle cx="122" cy="152" r="22" fill="#f8fbf4" />
        <g clipPath={`url(#${id('eyeL')})`}>
          <g data-part="irisL">
            <circle cx="122" cy="152" r="17" fill={`url(#${id('iris')})`} />
            <ellipse cx="122" cy="152" rx="6" ry="12" fill="#1d2420" />
            <circle cx="116" cy="145" r="4.5" fill="#ffffff" />
            <circle cx="127" cy="159" r="2" fill="#ffffff" opacity="0.8" />
          </g>
          <rect data-part="lidL" x="98" y="128" width="48" height="0" fill="#8b9aad" />
        </g>
        <circle cx="198" cy="152" r="22" fill="#f8fbf4" />
        <g clipPath={`url(#${id('eyeR')})`}>
          <g data-part="irisR">
            <circle cx="198" cy="152" r="17" fill={`url(#${id('iris')})`} />
            <ellipse cx="198" cy="152" rx="6" ry="12" fill="#1d2420" />
            <circle cx="192" cy="145" r="4.5" fill="#ffffff" />
            <circle cx="203" cy="159" r="2" fill="#ffffff" opacity="0.8" />
          </g>
          <rect data-part="lidR" x="174" y="128" width="48" height="0" fill="#8b9aad" />
        </g>

        {/* gold glasses */}
        <path d="M90 150 L 70 146" stroke="#b88a2c" strokeWidth="5" strokeLinecap="round" />
        <path d="M230 150 L 250 146" stroke="#b88a2c" strokeWidth="5" strokeLinecap="round" />
        <circle cx="122" cy="152" r="30" fill="none" stroke={`url(#${id('gold')})`} strokeWidth="7" />
        <circle cx="198" cy="152" r="30" fill="none" stroke={`url(#${id('gold')})`} strokeWidth="7" />
        <path d="M150 146 C 156 140, 164 140, 170 146" fill="none" stroke={`url(#${id('gold')})`} strokeWidth="6" strokeLinecap="round" />
        <path d="M104 132 C 110 127, 118 125, 126 125" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
        <path d="M180 132 C 186 127, 194 125, 202 125" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.55" />

        <path data-part="browL" d="M102 112 C 112 104, 128 104, 138 110" fill="none" stroke="#5f6d7f" strokeWidth="6" strokeLinecap="round" />
        <path data-part="browR" d="M182 110 C 192 104, 208 104, 218 112" fill="none" stroke="#5f6d7f" strokeWidth="6" strokeLinecap="round" />

        {/* nose */}
        <path d="M151 186 C 151 182, 169 182, 169 186 C 169 191, 163 195, 160 196 C 157 195, 151 191, 151 186 Z" fill="#c58796" />
        <path d="M160 196 L 160 203" stroke="#4a3b46" strokeWidth="2.5" strokeLinecap="round" />

        {/* the six mouths, one shown at a time */}
        <g fill="none" stroke="#4a3b46" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" transform="translate(160 205) scale(1.3) translate(-160 -205)">
          <g data-part="mX">
            <path d="M146 203 C 150 210, 157 210, 160 204 C 163 210, 170 210, 174 203" />
          </g>
          <g data-part="mB" display="none">
            <path d="M147 206 C 152 208, 168 208, 173 206" />
          </g>
          <g data-part="mC" display="none">
            <path d="M147 204 C 152 202, 168 202, 173 204 C 170 213, 150 213, 147 204 Z" fill="#5a2f3c" />
            <path d="M150 204.5 C 156 203.5, 164 203.5, 170 204.5 L 169 207 C 163 206, 157 206, 151 207 Z" fill="#ffffff" stroke="none" />
          </g>
          <g data-part="mD" display="none">
            <path d="M146 204 C 152 201, 168 201, 174 204 C 174 220, 146 220, 146 204 Z" fill="#5a2f3c" />
            <path d="M151 214 C 155 209, 165 209, 169 214 C 165 218, 155 218, 151 214 Z" fill="#e0788a" stroke="none" />
            <path d="M150 204.5 C 156 203, 164 203, 170 204.5 L 169 207 C 163 206, 157 206, 151 207 Z" fill="#ffffff" stroke="none" />
          </g>
          <g data-part="mE" display="none">
            <ellipse cx="160" cy="210" rx="9" ry="10" fill="#5a2f3c" />
            <ellipse cx="160" cy="215" rx="5.5" ry="3.5" fill="#e0788a" stroke="none" />
          </g>
          <g data-part="mF" display="none">
            <ellipse cx="160" cy="208" rx="5" ry="5.5" fill="#5a2f3c" />
          </g>
        </g>

        <g stroke="#f4f6f9" strokeWidth="1.6" strokeLinecap="round" opacity="0.9">
          <path d="M120 198 L 82 190" />
          <path d="M120 205 L 80 206" />
          <path d="M122 212 L 86 222" />
          <path d="M200 198 L 238 190" />
          <path d="M200 205 L 240 206" />
          <path d="M198 212 L 234 222" />
        </g>
      </g>

      {/* collar over the neck */}
      <path d="M116 262 C 130 256, 146 266, 160 280 C 174 266, 190 256, 204 262 L 206 274 C 190 270, 176 278, 160 296 C 144 278, 130 270, 114 274 Z" fill="#ffffff" stroke="#c9cfd9" strokeWidth="1.5" />

      {/* the pencil arm: hangs at his side, lifts for gestures */}
      <g data-part="arm">
        <g transform="rotate(-8 80 395)">
          <rect x="77" y="372" width="7" height="46" rx="2" fill="#f2c14e" stroke="#c99a2e" strokeWidth="1" />
          <path d="M78 418 L 88 418 L 83 430 Z" fill="#f3dcb0" />
          <path d="M81.5 425 L 84.5 425 L 83 430 Z" fill="#333333" />
        </g>
        <path d="M100 280 C 80 290, 64 320, 62 356 L 64 388 L 98 388 C 98 360, 106 330, 114 304 C 118 292, 112 280, 100 280 Z" fill={`url(#${id('coat')})`} stroke="#c9cfd9" strokeWidth="2" />
        <circle cx="98" cy="296" r="15" fill="#f6f7fa" />
        <path d="M63 380 L 99 380" stroke="#c9cfd9" strokeWidth="2" />
        <ellipse cx="81" cy="394" rx="17" ry="13" fill={`url(#${id('fur')})`} />
        <path d="M70 398 C 72 403, 76 404, 78 400 M 80 401 C 82 406, 86 406, 88 401" stroke="#6f7f92" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  )
}
