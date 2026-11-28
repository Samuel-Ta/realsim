// The Shorts player: an Infinite Desk–style explainer. A 16:9 frame, a camera that never stops
// moving and cuts into macro close-ups, big captions a few words at a time in step with the narration,
// and Dr. Toby in the corner, lip-syncing. It ends by opening the matching live lab.

import { Canvas, useFrame } from '@react-three/fiber'
import { Bloom, DepthOfField, EffectComposer, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing'
import type { DepthOfFieldEffect } from 'postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { answerInWords, ApiError, askToby, buildFilm, directFilm, type BuiltFilm, type DirectedFilm, type TobyPlan, type WordAnswer } from '../api'
import { makeDirectedFilm } from './directed'
import { DPR, LITE, RECORDING } from './renderScale'
import { makeWhatIfFilm } from './whatIf'
import { makeWorldsFilm } from './worldsShort'
import { Toby2D } from '../toby/Toby2D'
import { hush, prefetchSpeech, prepareFilmVoice, readingMs, spareFilmVoice, speak } from '../teaching/speech'
import { TUTOR } from '../tutor'
import type { CutState } from './cutaway'
import { ROOM_BACKGROUND, StudioReflections } from './studio'
import { SHORT_LIST, shortById } from './catalog'
import { SHORTS } from './index'
import { films, personalise } from './personal'
import type { ShortDef, Shot, V3, YourNumber } from './types'
import './ShortPlayer.css'

// ---------- captions: short phrases, broken at punctuation, at most four words ----------
interface Chunk {
  start: number // character index of its first word
  text: string
}
function chunksOf(line: string): Chunk[] {
  const words: { i: number; w: string }[] = []
  const re = /\S+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) words.push({ i: m.index, w: m[0] })
  const out: Chunk[] = []
  let cur: typeof words = []
  const flush = () => {
    if (cur.length) out.push({ start: cur[0].i, text: cur.map((x) => x.w).join(' ') })
    cur = []
  }
  words.forEach((x, k) => {
    cur.push(x)
    const left = words.length - k - 1
    if (/[,.!?;:]$/.test(x.w) || (cur.length >= 4 && left !== 1) || cur.length >= 5) flush()
  })
  flush()
  return out
}

// ---------- the student's own numbers ----------
// Values come straight from the engine's readouts: formatted for reading, never recomputed or rounded
// into something else, and a readout without a value is simply skipped.
const SPOKEN: Record<string, [string, string]> = {
  s: ['second', 'seconds'],
  m: ['metre', 'metres'],
  cm: ['centimetre', 'centimetres'],
  mm: ['millimetre', 'millimetres'],
  km: ['kilometre', 'kilometres'],
  kg: ['kilogram', 'kilograms'],
  g: ['gram', 'grams'],
  N: ['newton', 'newtons'],
  J: ['joule', 'joules'],
  W: ['watt', 'watts'],
  V: ['volt', 'volts'],
  A: ['amp', 'amps'],
  'Ω': ['ohm', 'ohms'],
  Hz: ['hertz', 'hertz'],
  K: ['kelvin', 'kelvin'],
  Pa: ['pascal', 'pascals'],
  kPa: ['kilopascal', 'kilopascals'],
  '°': ['degree', 'degrees'],
  deg: ['degree', 'degrees'],
  rad: ['radian', 'radians'],
  'm/s': ['metre per second', 'metres per second'],
  'm/s²': ['metre per second squared', 'metres per second squared'],
  'km/s': ['kilometre per second', 'kilometres per second'],
  'rad/s': ['radian per second', 'radians per second'],
  'kg·m/s': ['kilogram metre per second', 'kilogram metres per second'],
  C: ['coulomb', 'coulombs'],
  'N/C': ['newton per coulomb', 'newtons per coulomb'],
  'V/m': ['volt per metre', 'volts per metre'],
  'm³': ['cubic metre', 'cubic metres'],
  L: ['litre', 'litres'],
  mol: ['mole', 'moles'],
}

function sayNumber(v: number) {
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const [m, e] = v.toExponential(2).split('e')
    return `${Number(m)} times ten to the ${Number(e)}`
  }
  return String(Number(v.toPrecision(3)))
}

function showNumber(v: number) {
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const [m, e] = v.toExponential(2).split('e')
    return `${Number(m)} × 10^${Number(e)}`
  }
  return String(Number(v.toPrecision(3)))
}

function lineFor(r: YourNumber): string | null {
  if (r.value === null || !Number.isFinite(r.value)) return null
  const unit = r.unit.trim()
  const words = SPOKEN[unit]
  const n = sayNumber(r.value)
  const u = words ? (Math.abs(r.value) === 1 ? words[0] : words[1]) : unit
  const label = r.label.charAt(0).toUpperCase() + r.label.slice(1)
  return `${label}: ${n}${u ? ` ${u}` : ''}.`
}

/** The Short with a closing segment about the student's own setup, before the outro. */
function withNumbers(def: ShortDef, nums: YourNumber[] | undefined): { shots: Shot[]; first: number; lines: { r: YourNumber; shot: number }[] } {
  if (!nums?.length) return { shots: def.shots, first: -1, lines: [] }
  const pick = [...nums.filter((r) => r.source === 'input').slice(0, 3), ...nums.filter((r) => r.source === 'result').slice(0, 4)]
  const said = pick.map((r) => ({ r, say: lineFor(r) })).filter((x): x is { r: YourNumber; say: string } => x.say !== null)
  if (!said.length) return { shots: def.shots, first: -1, lines: [] }
  const body = def.shots.slice(0, -1)
  const outro = def.shots[def.shots.length - 1]
  // film the numbers over the Short's calmer, wider shots
  const wide = body.filter((s) => (s.focus ?? 0) >= 14)
  const pool = wide.length ? wide : [outro]
  const strip = (s: Shot): Shot => ({ say: '', cam: s.cam, look: s.look, fov: s.fov, focus: s.focus })
  const intro: Shot = { ...strip(pool[0]), say: 'Now, your numbers.', toby: true }
  const each = said.map((x, i) => ({ ...strip(pool[(i + 1) % pool.length]), say: x.say }))
  const first = body.length
  return {
    shots: [...body, intro, ...each, outro],
    first,
    lines: said.map((x, i) => ({ r: x.r, shot: first + 1 + i })),
  }
}

// ---------- the shared playhead, read every frame by the 3D side ----------
interface Head {
  shot: Shot
  t0: number
  dur: number
  live: CutState
  target: CutState
}

const v = (a: V3) => new THREE.Vector3(...a)
const pair = (x: V3 | [V3, V3]): [V3, V3] => (Array.isArray(x[0]) ? (x as [V3, V3]) : [x as V3, x as V3])
const ease = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * p)

function rate(key: string) {
  if (key.startsWith('cut')) return 1.5
  if (key === 'switch') return 7
  if (key === 'glow') return 7
  if (key === 'mode') return 60
  return 2.2
}

function Rig({ head, focus }: { head: Head; focus: { target: THREE.Vector3; range: number } }) {
  const pos = useMemo(() => new THREE.Vector3(), [])
  const look = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, clock }, dt) => {
    // scene values ease towards their targets
    for (const k of Object.keys(head.target)) {
      const cur = head.live[k] ?? 0
      head.live[k] = cur + (head.target[k] - cur) * (1 - Math.exp(-dt * rate(k)))
    }
    // the camera: a slow push for the whole shot, with a little hand-held breathing
    const s = head.shot
    const p = Math.min(1, Math.max(0, (performance.now() - head.t0) / head.dur))
    const e = 0.35 * p + 0.65 * ease(p)
    const [c0, c1] = s.cam
    const [l0, l1] = pair(s.look)
    pos.copy(v(c0)).lerp(v(c1), e)
    look.copy(v(l0)).lerp(v(l1), e)
    const d = pos.distanceTo(look)
    const t = clock.elapsedTime
    pos.x += Math.sin(t * 0.61) * d * 0.004
    pos.y += Math.sin(t * 0.83 + 1) * d * 0.003
    camera.position.copy(pos)
    camera.lookAt(look)
    const cam = camera as THREE.PerspectiveCamera
    const fov = s.fov ?? 32
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    focus.target.copy(look)
    focus.range = s.focus ?? 4
  })
  return null
}

export function Effects({ focus }: { focus: { target: THREE.Vector3; range: number } }) {
  const dof = useRef<DepthOfFieldEffect>(null)
  useFrame(() => {
    const d = dof.current
    if (!d) return
    d.target = focus.target
    const coc = d.cocMaterial as unknown as { worldFocusRange: number }
    coc.worldFocusRange = focus.range
  })
  return (
    <EffectComposer multisampling={0}>
      {!RECORDING && !LITE.has('ao') && <N8AO aoRadius={1.2} distanceFalloff={0.6} intensity={2.2} halfRes quality="medium" />}
      {!RECORDING && !LITE.has('dof') ? <DepthOfField ref={dof} target={[0, 0, 0]} worldFocusRange={4} bokehScale={7} /> : <></>}
      {!LITE.has('bloom') ? <Bloom mipmapBlur luminanceThreshold={1.1} luminanceSmoothing={0.25} intensity={0.6} /> : <></>}
      <ToneMapping mode={ToneMappingMode.AGX} />
      <Vignette offset={0.28} darkness={0.48} />
    </EffectComposer>
  )
}

function stateAt(initial: CutState, shots: Shot[], index: number): CutState {
  // the scene as it should look at the start of shot `index`
  const s: CutState = { ...initial }
  shots.slice(0, index).forEach((sh) => {
    Object.assign(s, sh.set ?? {}, sh.cue?.set ?? {})
  })
  Object.assign(s, shots[index]?.set ?? {})
  return s
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * inline: played inside a lab's own view (no backdrop, no feed controls); it hands back to the live lab
 * at the end. Otherwise it is a full-screen player.
 */
export default function ShortPlayer({ startId, from = 0, numbers, inline = false, question, onClose, onTry }: { startId?: string; from?: number; numbers?: YourNumber[]; inline?: boolean; question?: string; onClose: () => void; onTry: (lab: string) => void }) {
  const [index, setIndex] = useState(() => Math.max(0, SHORTS.findIndex((s) => s.id === startId)))
  // a student's own "why" question: the backend picks the film and words it for them (checked there)
  // first the film builder tries to make a new film for it; if no template fits, the closest ready-made film is cut for it
  // and when no ready-made film fits either, the director makes a new one from Wikipedia and the 3D kit
  const [asked, setAsked] = useState<{ q: string; plan: TobyPlan | null; error: string | null; built?: BuiltFilm; tried?: boolean; directing?: boolean; directed?: DirectedFilm } | null>(() => (question ? { q: question, plan: null, error: null } : null))
  const thinking = !!asked && !asked.plan && !asked.error && !asked.built && !asked.directed
  // no film fits the question: Dr. Toby answers in a few plain words instead (checked by the backend)
  const [words, setWords] = useState<{ q: string; loading: boolean; a: WordAnswer | null } | null>(null)
  const base = SHORTS[index]
  const def = useMemo(() => {
    if (asked?.directed) return makeDirectedFilm(asked.directed)
    const b = asked?.built
    if (b) return (b.template === 'whatif' ? makeWhatIfFilm(b) : makeWorldsFilm(b)) ?? base
    return asked?.plan && asked.plan.film === base.id ? personalise(base, asked.plan) : base
  }, [asked, base])
  // the student's numbers belong to the Short they came with, not to the others in the feed
  const own = def.id === startId ? numbers : undefined
  const story = useMemo(() => withNumbers(def, own), [def, own])
  const shots = story.shots
  const [shot, setShot] = useState(0)
  const [word, setWord] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [done, setDone] = useState(false)
  const [muted, setMuted] = useState(false)
  const mutedRef = useRef(false)
  const token = useRef(0)
  const bar = useRef<HTMLDivElement>(null)
  // the film's voice: Gemini's when it can (a film made for a question waits while it's recorded), else Piper's
  const fresh = !!(asked?.plan || asked?.built || asked?.directed)
  const lines = useMemo(() => shots.map((s) => s.say).filter((t) => t.trim()), [shots])
  const [voiced, setVoiced] = useState<{ lines: string[]; voice: 'gemini' | 'piper' } | null>(null)
  const ready = voiced?.lines === lines
  const voicing = fresh && !thinking && !asked?.error && !ready
  useEffect(() => {
    if (thinking || asked?.error) return
    const ctrl = new AbortController()
    prepareFilmVoice(lines, fresh && !mutedRef.current, ctrl.signal).then((voice) => !ctrl.signal.aborted && setVoiced({ lines, voice }))
    return () => ctrl.abort()
  }, [lines, fresh, thinking, asked?.error])
  // watched to the end in Piper's voice: Gemini may voice it for next time (only while today's spare requests last)
  useEffect(() => {
    if (done && voiced?.lines === lines && voiced.voice === 'piper' && !mutedRef.current) spareFilmVoice(lines)
  }, [done, voiced, lines])
  const head = useMemo<Head>(() => ({ shot: shots[0], t0: performance.now(), dur: 3000, live: { ...def.initial }, target: { ...def.initial } }), [def, shots])
  const focus = useMemo(() => ({ target: new THREE.Vector3(), range: 4 }), [])

  const play = useCallback(
    async (from: number) => {
      const my = ++token.current
      hush()
      setDone(false)
      setPlaying(true)
      if (!mutedRef.current) prefetchSpeech(shots[from]?.say ?? '')
      const start = stateAt(def.initial, shots, from)
      Object.assign(head.target, start)
      Object.assign(head.live, start)
      for (let i = from; i < shots.length; i++) {
        if (my !== token.current) return
        const s = shots[i]
        Object.assign(head.target, s.set ?? {})
        if (s.snap) Object.assign(head.live, s.set ?? {})
        head.shot = s
        head.dur = readingMs(s.say) * 1.15 + 500
        head.t0 = performance.now()
        setShot(i)
        setWord(0)
        let cued = false
        const cue = () => {
          if (cued || !s.cue || my !== token.current) return
          cued = true
          Object.assign(head.target, s.cue.set)
        }
        const timer = s.cue ? setTimeout(cue, s.cue.at * head.dur) : undefined
        // fetch the next line's voice while this one plays
        if (!mutedRef.current && shots[i + 1]) prefetchSpeech(shots[i + 1].say)
        await speak(s.say, mutedRef.current, () => my === token.current, (ci) => my === token.current && setWord(ci))
        clearTimeout(timer)
        if (my !== token.current) return
        cue()
        await sleep(i === shots.length - 1 ? 200 : 420)
      }
      if (my !== token.current) return
      setPlaying(false)
      setDone(true)
    },
    [def, head, shots],
  )

  useEffect(() => {
    if (!asked || asked.plan || asked.error || asked.built || asked.tried) return
    const ctrl = new AbortController()
    const q = asked.q
    buildFilm(q, ctrl.signal)
      .then((built) => {
        first.current = 0
        setShot(0)
        setAsked({ q, plan: null, error: null, built })
      })
      .catch((e: Error) => {
        if (e.name === 'AbortError') return
        // no template fits (or the builder is unavailable): cut one of the ready-made films for it instead
        setAsked({ q, plan: null, error: null, tried: true })
      })
    return () => ctrl.abort()
  }, [asked])
  useEffect(() => {
    if (!asked || !asked.tried || asked.plan || asked.error || asked.directing || asked.directed) return
    const ctrl = new AbortController()
    const q = asked.q
    askToby(q, films(), ctrl.signal)
      .then((plan) => {
        const i = SHORTS.findIndex((s) => s.id === plan.film)
        if (i < 0) throw new Error('Dr. Toby picked an explainer RealSim doesn’t have.')
        first.current = 0
        setShot(0)
        setIndex(i)
        setAsked({ q, plan, error: null, tried: true })
      })
      .catch((e: Error) => {
        if (e.name === 'AbortError') return
        // "no film for that": the director makes one (any other failure is shown as it is)
        if (e instanceof ApiError && e.status === 422) setAsked({ q, plan: null, error: null, tried: true, directing: true })
        else setAsked({ q, plan: null, error: e.message, tried: true })
      })
    return () => ctrl.abort()
  }, [asked])
  useEffect(() => {
    if (!asked?.directing || asked.directed) return
    const ctrl = new AbortController()
    const q = asked.q
    directFilm(q, ctrl.signal)
      .then((directed) => {
        first.current = 0
        setShot(0)
        setAsked({ q, plan: null, error: null, tried: true, directed })
      })
      .catch((e: Error) => {
        if (e.name === 'AbortError') return
        // the director couldn't make one: Dr. Toby answers in a few plain words instead
        setAsked({ q, plan: null, error: e.message, tried: true })
        setWords({ q, loading: true, a: null })
      })
    return () => ctrl.abort()
  }, [asked])
  useEffect(() => {
    if (!words?.loading) return
    const ctrl = new AbortController()
    const q = words.q
    answerInWords(q, films(), ctrl.signal)
      .then((a) => setWords({ q, loading: false, a }))
      .catch((e: Error) => e.name !== 'AbortError' && setWords({ q, loading: false, a: null }))
    return () => ctrl.abort()
  }, [words])
  // he says the answer out loud (his mouth follows the voice)
  useEffect(() => {
    const a = words?.a
    if (!a) return
    const my = ++token.current
    const ctrl = new AbortController()
    void prepareFilmVoice([a.answer], !mutedRef.current, ctrl.signal, 25000).then(() => {
      if (my === token.current) void speak(a.answer, mutedRef.current, () => my === token.current)
    })
    return () => {
      ctrl.abort()
      token.current++
      hush()
    }
  }, [words?.a])
  const ask = (q: string) => {
    if (q.trim().length < 3) return
    token.current++
    hush()
    setPlaying(false)
    setDone(false)
    setWords(null)
    setAsked({ q: q.trim(), plan: null, error: null })
  }
  // open one of the films (from the answer in words)
  const watch = (id: string) => {
    const i = SHORTS.findIndex((x) => x.id === id)
    if (i < 0) return
    token.current++
    hush()
    setShot(0)
    setWords(null)
    setAsked(null)
    setIndex(i)
  }

  const pause = useCallback(() => {
    token.current++
    hush()
    setPlaying(false)
  }, [])

  // start (and restart when the Short changes); stop the voice on the way out
  const first = useRef(from)
  useEffect(() => {
    if (thinking || asked?.error || !ready) return
    play(first.current)
    first.current = 0
    return () => {
      token.current++
      hush()
    }
  }, [play, thinking, asked?.error, ready])

  const toggle = useCallback(() => (playing ? pause() : done ? play(0) : play(shot)), [playing, pause, done, play, shot])
  const toggleMute = () => {
    mutedRef.current = !mutedRef.current
    setMuted(mutedRef.current)
    if (playing) play(shot) // the current line again, with or without the voice
  }
  const go = (d: number) => {
    const n = index + d
    if (n < 0 || n >= SHORTS.length) return
    token.current++
    hush()
    setShot(0)
    setWords(null)
    setAsked(null)
    setIndex(n)
  }

  // keyboard: Esc closes, Space pauses, arrows move through the feed (and the lab underneath ignores them)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea')
      if (typing && e.key !== 'Escape') return
      if (e.key === 'Escape') onClose()
      else if (e.key === ' ') toggle()
      else if (e.key === 'ArrowDown') go(1)
      else if (e.key === 'ArrowUp') go(-1)
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // the progress line under the frame
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const p = Math.min(1, (performance.now() - head.t0) / head.dur)
      const total = done ? 1 : (shot + (playing ? p : 0)) / shots.length
      bar.current?.style.setProperty('--p', String(total))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [shot, playing, done, shots, head])

  const line = shots[shot]?.say ?? ''
  const chunks = useMemo(() => chunksOf(line), [line])
  let ci = 0
  chunks.forEach((c, k) => {
    if (c.start <= word) ci = k
  })
  const caption = done || thinking || voicing || asked?.error ? null : chunks[ci]
  // every film is titled by the question it answers; the end card gives the answer in brief
  const info = shortById(def.id)
  const shown = asked?.plan || asked?.built || asked?.directed ? def.title : (info?.question ?? def.title)
  const brief = asked?.directed ? asked.directed.answer : asked?.built ? asked.built.answer : asked?.plan ? asked.plan.outro : info?.answer
  const tags = playing ? (shots[shot]?.tags ?? []) : []

  return (
    <div className={inline ? 'short-inline' : 'short-overlay'} role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : true} aria-label={def.title}>
      <div className="short-frame" onClick={toggle}>
        {/* nothing is built until the film is known: no scene is swapped out under the student's question */}
        {!(thinking || asked?.error) && (
        <Canvas
          frameloop={done ? 'demand' : 'always'}
          shadows={LITE.has('shadows') ? false : 'soft'}
          dpr={DPR}
          gl={{ antialias: false, powerPreference: 'high-performance' }}
          camera={{ fov: 40, near: 0.03, far: 500, position: [2, 33, 40] }}
          onCreated={({ scene }) => {
            scene.background = new THREE.Color(ROOM_BACKGROUND)
          }}
        >
          {!LITE.has('env') && <StudioReflections />}
          <def.Scene live={head.live} tags={tags} />
          <Rig head={head} focus={focus} />
          {!LITE.has('effects') && <Effects focus={focus} />}
        </Canvas>
        )}

        {!(thinking || asked?.error) && (
          <div className={`toby-corner short-toby${shots[shot]?.toby && !done ? ' to-camera' : ''}`} aria-hidden>
            <Toby2D />
          </div>
        )}

        {caption && (
          <p className="short-caption" key={`${index}-${shot}-${ci}`} aria-live="polite">
            {caption.text}
          </p>
        )}


        {story.lines.length > 0 && shot >= story.first && !done && (
          <aside className="short-nums" aria-label="Your numbers">
            <span>Your numbers, from the physics engine</span>
            {story.lines.map(({ r, shot: at }) => (
              <div key={r.id} className={at === shot ? 'on' : at < shot ? 'said' : ''}>
                <em>{r.label}</em>
                <b>
                  {showNumber(r.value!)} <small>{r.unit}</small>
                </b>
              </div>
            ))}
          </aside>
        )}

        <div className="short-top">
          <button type="button" className="short-ic" aria-label={playing ? 'Pause' : 'Play'} onClick={(e) => (e.stopPropagation(), toggle())}>
            {playing ? (
              <svg viewBox="0 0 24 24" width="20" height="20">
                <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
                <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20">
                <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
              </svg>
            )}
          </button>
          <button type="button" className="short-ic" aria-label={muted ? 'Sound on' : 'Mute'} onClick={(e) => (e.stopPropagation(), toggleMute())}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
              {muted ? <path d="m16 9 5 6m0-6-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
            </svg>
          </button>
        </div>

        {asked?.error && words && (
          <div className="short-think short-words" onClick={(e) => e.stopPropagation()}>
            <div className="short-words-toby" aria-hidden>
              <Toby2D />
            </div>
            <div className="short-words-body">
              <b>{words.a?.title ?? `“${asked.q}”`}</b>
              {words.loading ? (
                <p className="short-words-text">
                  <span className="short-dots" aria-hidden /> {TUTOR.name} is thinking
                </p>
              ) : (
                <p className="short-words-text">{words.a?.answer ?? asked.error}</p>
              )}
              {words.a?.source === 'ai' && <small className="short-made">No film for this one yet, so here’s the short answer.</small>}
              {(() => {
                const near = words.a?.film ? shortById(words.a.film) : undefined
                return (
                  near && (
                    <div className="short-words-acts">
                      <button type="button" className="short-try" onClick={() => onTry(near.lab)}>
                        Open the closest lab
                      </button>
                      <button type="button" className="short-again" onClick={() => watch(near.id)}>
                        Watch {near.question}
                      </button>
                    </div>
                  )
                )
              })()}
              {!words.loading && (
                <div className="short-words-more">
                  <span>Or watch one of these</span>
                  <div>
                    {SHORT_LIST.filter((x) => x.id !== words.a?.film)
                      .slice(0, 3)
                      .map((x) => (
                        <button key={x.id} type="button" onClick={() => watch(x.id)}>
                          {x.question}
                        </button>
                      ))}
                  </div>
                </div>
              )}
              <AskBox onAsk={ask} />
            </div>
          </div>
        )}

        {(thinking || voicing || (asked?.error && !words)) && (
          <div className="short-think" onClick={(e) => e.stopPropagation()}>
            {thinking || voicing ? (
              <>
                <span className="short-dots" aria-hidden />
                <span>
                  {voicing
                    ? `${TUTOR.name} is recording the voice-over for`
                    : asked?.directing
                      ? `${TUTOR.name} is looking it up and making a film for`
                      : `${TUTOR.name} is picking an experiment for`}
                </span>
              </>
            ) : (
              <span>{asked!.error}</span>
            )}
            <b>“{asked!.q}”</b>
            {asked?.error && <AskBox onAsk={ask} />}
          </div>
        )}

        <div className="short-info" hidden={done || thinking || voicing || !!asked?.error}>
          {!inline && (
            <span className="short-chan">
              <i className="short-avatar" aria-hidden />
              RealSim, with {TUTOR.name}
            </span>
          )}
          <b>{shown}</b>
          {asked?.directed && (
            <small className="short-made">
              Made for your question{asked.directed.source ? `, from Wikipedia: ${asked.directed.source.title}` : ''}
            </small>
          )}
          {asked?.built && <small className="short-made">Made for your question. Every number comes from the physics engine</small>}
          {asked?.plan && (
            <small className="short-made">
              {asked.plan.source === 'ai' ? 'Made for your question' : `The closest film: ${base.title}`}
            </small>
          )}
        </div>
        {inline && (
          <button type="button" className="short-back" onClick={(e) => (e.stopPropagation(), onClose())}>
            Back to the live lab
          </button>
        )}

        {done && (
          <div className="short-end" onClick={(e) => e.stopPropagation()}>
            <b>{shown}</b>
            {brief && (
              <p className="short-brief">
                <span>In short</span>
                {brief}
              </p>
            )}
            {(inline || def.lab) && (
              <button type="button" className="short-try" onClick={() => (inline ? onClose() : onTry(def.lab))}>
                {inline ? 'Back to the live lab' : asked?.directed ? 'Open the closest lab' : 'Open the lab'}
              </button>
            )}
            {asked?.built?.template === 'worlds' && <small className="short-credits">Planet maps: Solar System Scope (CC BY 4.0).</small>}
            {asked?.directed && (asked.directed.source || asked.directed.props.some((p) => p.credit)) && (
              <small className="short-credits">
                {asked.directed.source && (
                  <>
                    Facts:{' '}
                    <a href={asked.directed.source.url} target="_blank" rel="noreferrer">
                      Wikipedia, {asked.directed.source.title}
                    </a>{' '}
                    (CC BY-SA).{' '}
                  </>
                )}
                {asked.directed.props
                  .map((p) => p.credit)
                  .filter(Boolean)
                  .join('. ')}
              </small>
            )}
            <button type="button" className="short-again" onClick={() => play(0)}>
              Watch again
            </button>
            <AskBox onAsk={ask} />
          </div>
        )}

        <div className="short-bar" ref={bar} aria-hidden />
      </div>

      {!inline && <aside className="short-side">
        <button type="button" className="short-act" aria-label="Previous explainer" disabled={index === 0} onClick={() => go(-1)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="m6 15 6-6 6 6" />
          </svg>
        </button>
        <button type="button" className="short-act" aria-label="Next explainer" disabled={index === SHORTS.length - 1} onClick={() => go(1)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <span className="short-gap" />
        <button type="button" className="short-act" aria-label="Watch again" onClick={() => play(0)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7" />
            <path d="M3 4v5h5" />
          </svg>
          <small>Replay</small>
        </button>
        <button type="button" className="short-act" aria-label="Open the lab" disabled={!def.lab} onClick={() => def.lab && onTry(def.lab)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" />
          </svg>
          <small>Lab</small>
        </button>
        <button type="button" className="short-act" aria-label="Close" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
          <small>Close</small>
        </button>
      </aside>}
    </div>
  )
}

/** "Ask Dr. Toby another why": a question becomes an explainer cut for it. */
function AskBox({ onAsk }: { onAsk: (q: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <form
      className="short-ask"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        onAsk(ref.current?.value ?? '')
      }}
    >
      <input ref={ref} aria-label={`Ask ${TUTOR.name} a question`} placeholder="Ask another question" maxLength={300} />
      <button type="submit">Ask</button>
    </form>
  )
}
