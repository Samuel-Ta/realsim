import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { TUTOR } from '../tutor'
import { buddyAsk, buddyTour, frameUrl, prepareFrames } from '../api'
import { withSigma } from '../format'
import type { BuddyAnswer, BuddyStep, CompareRequest, CompareResponse, QA, SimulateResponse, Trial } from '../types'
import { measuredMotion } from '../motion'
import { NO_LAYERS, type Layers } from '../buddyLayers'
import { SceneNotes, SceneStage } from './BuddyScene'
import './Buddy.css'

// RealSim Buddy: explanations made of speech and drawing, either as its own
// animation of the throw or on the student's own video. The script only chooses
// and orders the drawings; every position comes from the fit, and on the video
// it is mapped onto the footage by the fit's metres-to-pixels matrix.

interface Props {
  trials: Trial[]
  request: CompareRequest | null
  comparison: CompareResponse | null
  sim: SimulateResponse | null
  llmStatus: string | null
}

const MAX_FRAMES = 90 // preloaded frames per replay
const SLOW = 0.25 // replay speed

// Minimal browser speech-recognition types; not every browser has it.
interface Recognition {
  lang: string
  interimResults: boolean
  onresult: ((e: { results: { [i: number]: { [i: number]: { transcript: string } } } }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}
type RecognitionCtor = new () => Recognition

function speechCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export default function Buddy({ trials, request, comparison, sim, llmStatus }: Props) {
  const fitted = trials.filter((t) => t.m.fit && t.m.fit.world_to_px.length)
  const trial = fitted.at(-1) ?? null
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState<string | null>(null)
  const [frames, setFrames] = useState<Map<number, string>>(new Map())
  const [frameIds, setFrameIds] = useState<number[]>([])
  const [tau, setTau] = useState(0)
  const [layers, setLayers] = useState<Layers>(NO_LAYERS)
  const [caption, setCaption] = useState('')
  const [progress, setProgress] = useState<[number, number]>([0, 0])
  const [source, setSource] = useState<BuddyAnswer | null>(null)
  const [muted, setMuted] = useState(false)
  const [question, setQuestion] = useState('')
  const [thinking, setThinking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const [history, setHistory] = useState<QA[]>([])
  const [view, setView] = useState<'animation' | 'video'>('animation')
  const framesFor = useRef<string | null>(null) // the video whose frames are loaded
  const run = useRef(0) // the current performance; a new one or Stop makes the old one give up
  const mutedRef = useRef(false)
  const recognition = useRef<Recognition | null>(null)
  const urls = useRef<string[]>([])

  useEffect(
    () => () => {
      run.current += 1
      window.speechSynthesis?.cancel()
      urls.current.forEach((u) => URL.revokeObjectURL(u))
    },
    [],
  )

  const stop = () => {
    run.current += 1
    window.speechSynthesis?.cancel()
    setOpen(false)
    setCaption('')
    setLoading(null)
  }

  const speak = (text: string, token: number) =>
    new Promise<void>((resolve) => {
      // Reading time as a floor and a safety net: speech events can go missing.
      const reading = Math.max(1600, text.split(/\s+/).length * 360)
      const synth = window.speechSynthesis
      if (mutedRef.current || !synth || token !== run.current) {
        setTimeout(resolve, reading)
        return
      }
      const u = new SpeechSynthesisUtterance(text)
      u.rate = 1.02
      const done = setTimeout(resolve, reading * 2 + 2000)
      u.onend = () => {
        clearTimeout(done)
        resolve()
      }
      u.onerror = () => {
        clearTimeout(done)
        setTimeout(resolve, reading)
      }
      synth.cancel()
      synth.speak(u)
    })

  // Fetch the flight's frames once, so the replay is smooth.
  const prepare = async (t: Trial, token: number) => {
    if (framesFor.current === t.videoId) return true
    setLoading('Getting your video ready…')
    const fit = t.m.fit!
    const first = Math.max(0, fit.frames_used[0] - 6)
    const last = Math.min(t.m.t.length - 1, fit.frames_used.at(-1)! + 8)
    const stride = Math.max(1, Math.ceil((last - first + 1) / MAX_FRAMES))
    const ids: number[] = []
    for (let i = first; i <= last; i += stride) ids.push(i)
    await prepareFrames(t.videoId, first, last, stride).catch(() => undefined) // only a speed-up
    const next = new Map<number, string>()
    let done = 0
    const fetchFrame = async (i: number) => {
      const res = await fetch(frameUrl(t.videoId, i))
      if (!res.ok) throw new Error('Could not load the video frames.')
      const url = URL.createObjectURL(await res.blob())
      urls.current.push(url)
      next.set(i, url)
      done += 1
      if (token === run.current) setLoading(`Getting your video ready… ${Math.round((100 * done) / ids.length)}%`)
    }
    for (let k = 0; k < ids.length; k += 6) {
      if (token !== run.current) return false
      await Promise.all(ids.slice(k, k + 6).map(fetchFrame))
    }
    setFrames(next)
    setFrameIds(ids)
    framesFor.current = t.videoId
    return true
  }

  const perform = async (answer: BuddyAnswer, t: Trial, token: number) => {
    const fit = t.m.fit!
    const motion = measuredMotion(fit)
    const moment = (name: string | null) => {
      if (name === 'launch') return 0
      if (name === 'landing') return motion.tLand * 0.97
      if (name === 'top') return Math.max(0, fit.launch_vy.value / fit.g.value)
      return motion.tLand / 2
    }
    setSource(answer)
    setLayers(NO_LAYERS)
    setTau(motion.tLand / 2)
    for (let k = 0; k < answer.steps.length; k++) {
      if (token !== run.current) return
      const step: BuddyStep = answer.steps[k]
      setProgress([k + 1, answer.steps.length])
      setCaption(step.say)
      const speech = speak(step.say, token)
      switch (step.action) {
        case 'clear':
          setLayers(NO_LAYERS)
          break
        case 'velocity':
          setLayers((l) => ({ ...l, velocity: true, panel: null }))
          break
        case 'gravity':
          setLayers((l) => ({ ...l, gravity: true, panel: null }))
          break
        case 'ghost':
          setLayers((l) => ({ ...l, ghost: true, panel: null }))
          break
        case 'row':
        case 'check':
          if (step.target) setLayers((l) => ({ ...l, panel: { kind: step.action as 'row' | 'check', id: step.target! } }))
          break
        case 'freeze':
          setTau(moment(step.target))
          setLayers((l) => ({ ...l, panel: null }))
          break
        case 'play': {
          setLayers((l) => ({ ...l, panel: null }))
          const from = -0.05
          const seconds = (motion.tLand - from) / SLOW
          let start = -1 // the first frame's time
          await new Promise<void>((resolve) => {
            const tick = (now: number) => {
              if (token !== run.current) return resolve()
              if (start < 0) start = now
              const elapsed = (now - start) / 1000
              if (elapsed >= seconds) {
                setTau(motion.tLand)
                return resolve()
              }
              setTau(from + elapsed * SLOW)
              requestAnimationFrame(tick)
            }
            requestAnimationFrame(tick)
          })
          break
        }
      }
      await speech
      await wait(250)
    }
    if (token === run.current) {
      setProgress([answer.steps.length, answer.steps.length])
      setCaption('')
    }
  }

  const start = async (getAnswer: () => Promise<BuddyAnswer>, keepHistoryFor?: string) => {
    if (!trial) return
    const token = ++run.current
    setError(null)
    window.speechSynthesis?.cancel()
    try {
      const answer = await getAnswer()
      if (token !== run.current) return
      setOpen(true)
      setLayers(NO_LAYERS)
      setCaption('')
      // The animation needs no frames, so they load in the background, ready for "Your video".
      const framesReady = prepare(trial, token).then(
        (ok) => {
          if (ok && token === run.current) setLoading(null)
          return ok
        },
        (e: Error) => {
          if (token === run.current) setLoading(`Couldn't load your video: ${e.message}`)
          return false
        },
      )
      if (view === 'video' && !(await framesReady)) return
      if (token !== run.current) return
      if (keepHistoryFor) {
        setHistory((h) => [...h, { question: keepHistoryFor, answer: answer.steps.map((s) => s.say).join(' ') }].slice(-4))
      }
      await perform(answer, trial, token)
    } catch (e) {
      if (token === run.current) {
        setError((e as Error).message)
        setOpen(false)
        setLoading(null)
      }
    }
  }

  const walk = () => {
    if (request) start(() => buddyTour(request))
  }

  const ask = async (text: string) => {
    const q = text.trim()
    if (!q || !request) return
    setThinking(true)
    setQuestion('')
    await start(async () => {
      try {
        return await buddyAsk(request, q, history)
      } finally {
        setThinking(false)
      }
    }, q)
  }

  const Speech = speechCtor()
  const micDown = (e: PointerEvent) => {
    e.preventDefault()
    if (!Speech) return
    setError(null)
    const rec = new Speech()
    rec.lang = 'en-US'
    rec.interimResults = false
    rec.onresult = (ev) => {
      const said = ev.results[0][0].transcript
      setQuestion(said)
      ask(said)
    }
    rec.onerror = (ev) => {
      setListening(false)
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') setError(`The microphone didn't work (${ev.error}). You can type your question instead.`)
    }
    rec.onend = () => setListening(false)
    recognition.current = rec
    setListening(true)
    rec.start()
  }
  const micUp = () => recognition.current?.stop()

  if (!trial || !request) return null
  const motion = measuredMotion(trial.m.fit!)

  return (
    <>
      <div className="buddy-dock" role="region" aria-label={`RealSim tutor ${TUTOR.name}`}>
        <button type="button" className="primary" onClick={walk} disabled={!comparison || thinking}>
          ▶ Walk me through it
        </button>
        <form
          className="buddy-ask"
          onSubmit={(e) => {
            e.preventDefault()
            ask(question)
          }}
        >
          {Speech && (
            <button
              type="button"
              className={`buddy-mic ${listening ? 'on' : ''}`}
              aria-label="Hold to ask out loud"
              title="Hold to ask out loud"
              disabled={!!llmStatus || thinking}
              onPointerDown={micDown}
              onPointerUp={micUp}
              onPointerLeave={micUp}
            >
              🎤
            </button>
          )}
          <input
            aria-label={`Ask ${TUTOR.name} a question`}
            placeholder={listening ? 'Listening…' : thinking ? 'Thinking… (the local model can take a minute)' : `Ask ${TUTOR.name}: why did it land there?`}
            value={question}
            maxLength={500}
            disabled={thinking}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button type="submit" disabled={!question.trim() || thinking}>
            Ask
          </button>
        </form>
        {llmStatus && <p className="small muted">The AI isn't available here, so questions get the walk-through.</p>}
        {error && <p className="error small">{error}</p>}
      </div>

      {open && (
        <div className="theatre" role="dialog" aria-label={`${TUTOR.name}'s explanation`}>
          <div className="theatre-bar">
            <strong>{TUTOR.name}</strong>
            <span className="small">
              {source?.source === 'ai' ? 'Written by AI, checked by RealSim' : 'Written by RealSim, from your measurement'} · Trial {trial.n}
            </span>
            <span className="theatre-actions">
              <span className="view-switch" role="group" aria-label="Show the explanation as">
                {(
                  [
                    ['animation', 'Animation'],
                    ['video', 'Your video'],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} type="button" className={view === v ? 'on' : undefined} aria-pressed={view === v} onClick={() => setView(v)}>
                    {label}
                  </button>
                ))}
              </span>
              <button
                type="button"
                onClick={() => {
                  mutedRef.current = !muted
                  setMuted(!muted)
                  if (!muted) window.speechSynthesis?.cancel()
                }}
              >
                {muted ? '🔇 Sound off' : '🔊 Sound on'}
              </button>
              <button type="button" onClick={stop}>
                ✕ Close
              </button>
            </span>
          </div>
          <div className="theatre-body">
            <div className="theatre-main">
              {view === 'animation' ? (
                <SceneStage trial={trial} motion={motion} tau={tau} layers={layers} sim={sim} />
              ) : loading || !frameIds.length ? (
                <p className="theatre-loading">{loading ?? 'Getting your video ready…'}</p>
              ) : (
                <Stage trial={trial} frames={frames} frameIds={frameIds} tau={tau} layers={layers} sim={sim} />
              )}
              {layers.panel && comparison && <EvidencePanel comparison={comparison} panel={layers.panel} />}
            </div>
            <SceneNotes fit={trial.m.fit!} motion={motion} tau={tau} layers={layers} sim={sim} />
          </div>
          <p className="theatre-caption" aria-live="polite">
            {caption || (progress[1] > 0 && progress[0] === progress[1] ? 'That was it. Ask me anything else below, or close this.' : '')}
          </p>
          {progress[1] > 0 && (
            <div className="theatre-steps" aria-hidden>
              {Array.from({ length: progress[1] }, (_, i) => (
                <span key={i} className={i < progress[0] ? 'on' : undefined} />
              ))}
            </div>
          )}
          {source && source.guards.length > 0 && <p className="small theatre-guards">RealSim's checks: {source.guards.join(' ')}</p>}
          <form
            className="buddy-ask theatre-ask"
            onSubmit={(e) => {
              e.preventDefault()
              ask(question)
            }}
          >
            <input
              aria-label="Ask a follow-up"
              placeholder={thinking ? 'Thinking…' : 'Ask a follow-up'}
              value={question}
              disabled={thinking}
              maxLength={500}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button type="submit" disabled={!question.trim() || thinking}>
              Ask
            </button>
          </form>
        </div>
      )}
    </>
  )
}

function EvidencePanel({ comparison, panel }: { comparison: CompareResponse; panel: NonNullable<Layers['panel']> }) {
  if (panel.kind === 'check') {
    const c = comparison.checks.find((x) => x.id === panel.id)
    if (!c) return null
    return (
      <div className={`evidence-panel check-${c.status}`}>
        <strong>{c.title}</strong>
        <p className="small">{c.detail}</p>
      </div>
    )
  }
  const r = comparison.rows.find((x) => x.id === panel.id)
  if (!r) return null
  return (
    <div className="evidence-panel">
      <strong>{r.quantity}</strong>
      <div className="evidence-values">
        <span>
          <small>predicted</small> {r.predicted.toFixed(3)} {r.unit}
        </span>
        <span>
          <small>measured</small> {withSigma(r.measured.value, r.measured.sigma)} {r.unit}
        </span>
        <span className={`verdict verdict-${r.verdict}`}>
          {r.verdict} <small>{Math.abs(r.z).toFixed(1)}σ</small>
        </span>
      </div>
    </div>
  )
}

interface StageProps {
  trial: Trial
  frames: Map<number, string>
  frameIds: number[]
  tau: number
  layers: Layers
  sim: SimulateResponse | null
}

function Stage({ trial, frames, frameIds, tau, layers, sim }: StageProps) {
  const fit = trial.m.fit!
  const motion = measuredMotion(fit)
  const H = fit.world_to_px
  const toPx = (x: number, y: number): [number, number] => {
    const w = H[2][0] * x + H[2][1] * y + H[2][2]
    return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w]
  }
  const videoT = fit.t_launch + tau
  // The nearest prepared frame to this moment.
  let shown = frameIds[0]
  for (const i of frameIds) {
    if (Math.abs(trial.m.t[i] - videoT) < Math.abs(trial.m.t[shown] - videoT)) shown = i
  }
  const { width, height } = trial.m
  const k = Math.max(width, 480) / 960 // drawings keep their size on large videos

  const [wx, wy] = motion.pos(tau)
  const [vx, vy] = motion.vel(tau)
  const [bx, by] = toPx(wx, wy)
  const [ex, ey] = toPx(wx + 0.01, wy)
  const rBall = Math.max((fit.ball_radius_m / 0.01) * Math.hypot(ex - bx, ey - by), 8 * k) // pixels per metre, here
  const vLand = motion.vel(motion.tLand - 1e-6)
  const reach = Math.abs(fit.launch_height.value) * 0.45
  const vScale = reach / Math.max(Math.hypot(vLand[0], vLand[1]), 0.3) // metres of arrow per m/s

  const arrow = (dx: number, dy: number, cls: string, label: string, ax = wx, ay = wy, labelLeft = false) => {
    const [x1, y1] = toPx(ax, ay)
    const [x2, y2] = toPx(ax + dx, ay + dy)
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < 6 * k) return null
    const ux = (x2 - x1) / len
    const uy = (y2 - y1) / len
    const head = Math.min(14 * k, len * 0.45)
    const hx = x2 - ux * head
    const hy = y2 - uy * head
    return (
      <g className={`t-arrow ${cls}`}>
        <line x1={x1} y1={y1} x2={hx} y2={hy} strokeWidth={4 * k} />
        <polygon points={`${x2},${y2} ${hx - uy * head * 0.55},${hy + ux * head * 0.55} ${hx + uy * head * 0.55},${hy - ux * head * 0.55}`} />
        {label && (
          <text x={labelLeft ? x2 - 10 * k : x2 + 8 * k} y={y2 + 5 * k} fontSize={18 * k} textAnchor={labelLeft ? 'end' : 'start'}>
            {label}
          </text>
        )}
      </g>
    )
  }

  const ghostPath = sim ? sim.x.map((x, i) => toPx(x, sim.y[i]).map((v) => v.toFixed(1)).join(',')).join(' ') : ''
  const inFlight = tau >= 0 && tau <= motion.tLand

  return (
    <div className="theatre-stage">
      <img src={frames.get(shown)} alt="Your video" draggable={false} />
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Physics drawn on your video">
        {/* where RealSim found the ball, so far */}
        <g className="t-trail">
          {trial.m.t.map((tt, i) =>
            trial.m.x_px[i] !== null && tt <= videoT && fit.frames_used.includes(i) ? (
              <circle key={i} cx={trial.m.x_px[i]!} cy={trial.m.y_px[i]!} r={2.6 * k} />
            ) : null,
          )}
        </g>
        {layers.ghost && sim && <polyline className="t-ghost" points={ghostPath} strokeWidth={3 * k} strokeDasharray={`${10 * k} ${7 * k}`} />}
        <circle className="t-ring" cx={bx} cy={by} r={rBall + 4 * k} strokeWidth={3 * k} />
        {layers.gravity && inFlight && arrow(0, -reach * 0.5, 'a-gravity', `gravity ${fit.g.value.toFixed(1)} m/s²`, wx - reach * 0.18, wy, true)}
        {layers.velocity && inFlight && (
          <>
            {arrow(vx * vScale, vy * vScale, 'a-v', '')}
            {arrow(vx * vScale, 0, 'a-vx', `${vx.toFixed(2)} m/s`)}
            {arrow(0, vy * vScale, 'a-vy', `${Math.abs(vy).toFixed(2)} m/s`)}
          </>
        )}
      </svg>
    </div>
  )
}
