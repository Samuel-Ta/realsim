// The teaching engine's runner: plays a lesson (declarative actions) over the 3D stage.
// Lesson-clock actions run in order on their own clock; simulation- and event-clock actions
// fire when playback passes their moment, so pausing or scrubbing never desynchronises them.
// Actions can only reveal, focus, play, freeze or narrate; numbers come from the scene graph.

import { useEffect, useImperativeHandle, useRef, useState, type Dispatch, type Ref, type SetStateAction } from 'react'
import type { Prediction, SceneGraph } from '../scene/SceneGraph'
import { LessonError, validateLesson, type EducationalAction } from '../teaching/actions'
import { hush, speak } from '../teaching/speech'
import type { Clock } from '../three/clock'
import { INITIAL_VIEW, type CameraCommand, type ViewState } from '../three/view'

export interface LessonHandle {
  stop: () => void
}

interface Props {
  ref?: Ref<LessonHandle>
  scene: SceneGraph
  clock: Clock
  setView: Dispatch<SetStateAction<ViewState>>
  setCamera: Dispatch<SetStateAction<CameraCommand | null>>
  llmStatus: string | null
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function LessonPlayer({ ref, scene, clock, setView, setCamera }: Props) {
  const [caption, setCaption] = useState('')
  const [running, setRunning] = useState(false)
  const [muted, setMuted] = useState(false)
  const [progress, setProgress] = useState<[number, number]>([0, 0])
  const [asking, setAsking] = useState<Prediction | null>(null)
  const [guess, setGuess] = useState<{ prediction: Prediction; choice: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const token = useRef(0)
  const mutedRef = useRef(false)
  const answer = useRef<((choice: string) => void) | null>(null)
  const unsubs = useRef<(() => void)[]>([])
  const nonce = useRef(0)

  const stop = () => {
    token.current += 1
    hush()
    unsubs.current.forEach((u) => u())
    unsubs.current = []
    setRunning(false)
    setCaption('')
    setAsking(null)
    answer.current = null
  }
  useImperativeHandle(ref, () => ({ stop }))
  // a new scene (a slider moved, a new problem) ends the lesson in progress
  useEffect(() => () => stop(), [scene]) // eslint-disable-line react-hooks/exhaustive-deps

  const camera = (view: CameraCommand['view'], target: string | null, duration: number) =>
    setCamera({ view, target, duration, nonce: ++nonce.current })

  const say = async (text: string, mine: number) => {
    if (!text) return
    setCaption(text)
    await speak(text, mutedRef.current, () => mine === token.current)
  }

  const apply = async (a: EducationalAction, mine: number) => {
    const now = performance.now()
    const ms = a.duration * 1000
    switch (a.type) {
      case 'show_scene':
        setView((v) => ({ ...v, focus: null, contact: null }))
        camera(a.params.view ?? 'overview', null, a.duration)
        break
      case 'focus':
        setView((v) => ({ ...v, focus: a.target ?? null }))
        camera(a.params.view ?? 'object_focus', a.target ?? null, a.duration)
        break
      case 'grow_force':
        // forces need the bodies see-through enough to show the ones acting at the contact
        setView((v) => ({ ...v, revealed: { ...v.revealed, [a.target!]: now }, mode: Math.max(v.mode, 0.7) }))
        break
      case 'decompose':
        setView((v) => ({ ...v, decompose: { force: a.target!, frame: a.params.frame!, start: now }, focus: a.target ?? null, mode: Math.max(v.mode, 0.8) }))
        camera(a.params.view ?? 'force_focus', a.target ?? null, a.duration)
        await wait(2700)
        break
      case 'highlight_contact':
        setView((v) => ({ ...v, contact: a.target ?? null, focus: a.target ?? null }))
        camera(a.params.view ?? 'contact_focus', a.target ?? null, a.duration)
        break
      case 'show_equation':
        setView((v) => ({ ...v, equations: [...v.equations.filter((e) => e !== a.target), a.target!] }))
        // scroll the solution panel only, never the page (the stage must stay in view)
        requestAnimationFrame(() => {
          const li = document.querySelector<HTMLElement>(`.steps li[data-step="${a.target}"]`)
          const box = li?.closest<HTMLElement>('.steps-scroll')
          if (li && box) box.scrollTo({ top: li.offsetTop - box.offsetTop - 8, behavior: 'smooth' })
        })
        break
      case 'show_answer':
        setView((v) => ({ ...v, answer: a.target ?? null }))
        break
      case 'play_motion': {
        setView((v) => ({ ...v, focus: null, contact: null, decompose: null }))
        clock.setSpeed(a.params.speed ?? 0.5)
        if (clock.direction < 0) clock.reverse()
        clock.seek(0)
        clock.play()
        const limit = performance.now() + ((clock.end / clock.speed) * 1000 + 4000)
        while (clock.playing && performance.now() < limit && mine === token.current) await wait(100)
        break
      }
      case 'freeze':
        clock.pause()
        if (a.start !== null && a.start !== undefined) clock.seek(a.start)
        break
      case 'ghost':
        setView((v) => ({ ...v, ghost: true }))
        break
      case 'clear':
        setView((v) => ({ ...INITIAL_VIEW, mode: v.mode, ghost: v.ghost }))
        break
      default:
        break // say, and visuals other families add (tighten_rope, torque_arc…), handled by their components
    }
    if (a.say) await say(a.say, mine)
    else if (a.type !== 'play_motion' && a.type !== 'decompose') await wait(Math.min(ms, 1500))
  }

  const askPrediction = (p: Prediction) =>
    new Promise<string>((resolve) => {
      setAsking(p)
      answer.current = (choice) => {
        setAsking(null)
        setGuess({ prediction: p, choice })
        resolve(choice)
      }
    })

  const start = async () => {
    stop()
    const mine = ++token.current
    setError(null)
    setGuess(null)
    let actions: EducationalAction[]
    try {
      actions = validateLesson(scene.educational.lesson, scene)
    } catch (e) {
      setError(e instanceof LessonError ? `This lesson was rejected: ${e.message}` : String(e))
      return
    }
    setRunning(true)
    setView((v) => ({ ...INITIAL_VIEW, mode: 0, ghost: v.ghost }))
    clock.pause()
    clock.seek(0)
    const timed = actions.filter((a) => a.clock !== 'lesson')
    const ordered = actions.filter((a) => a.clock === 'lesson')
    // simulation- and event-clock actions fire when playback passes their time
    for (const a of timed) {
      const time = a.clock === 'simulation' ? (a.start ?? 0) : scene.timeline?.events.find((e) => e.id === a.on_event || e.type === a.on_event)?.time
      if (time === undefined) continue
      unsubs.current.push(clock.onPass(time, () => void (mine === token.current && apply(a, mine))))
    }
    const prediction = scene.educational.predictions[0]
    for (let i = 0; i < ordered.length; i++) {
      if (mine !== token.current) return
      const a = ordered[i]
      setProgress([i + 1, ordered.length])
      if (a.type === 'play_motion' && prediction) {
        await say(prediction.question, mine)
        await askPrediction(prediction)
        if (mine !== token.current) return
      }
      await apply(a, mine)
      if (prediction && (a.type === 'play_motion' || (i === ordered.length - 1 && !ordered.some((x) => x.type === 'play_motion')))) {
        // the result, against what they predicted
        const g = guessRef.current
        if (g) await say(g.choice === g.prediction.answer ? 'You predicted that correctly.' : "That's not what you predicted. The worked solution shows why.", mine)
      }
      await wait(200)
    }
    if (mine === token.current) {
      setRunning(false)
      setCaption('')
    }
  }
  const guessRef = useRef(guess)
  guessRef.current = guess

  return (
    <div className="lesson">
      <div className="lesson-bar">
        {running ? (
          <button type="button" onClick={stop}>
            ■ Stop
          </button>
        ) : (
          <button type="button" className="primary" onClick={start}>
            ▶ Teach me this
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            mutedRef.current = !muted
            setMuted(!muted)
            if (!muted) hush()
          }}
        >
          {muted ? '🔇 Sound off' : '🔊 Sound on'}
        </button>
        {running && progress[1] > 0 && (
          <span className="lesson-steps" aria-hidden>
            {Array.from({ length: progress[1] }, (_, i) => (
              <span key={i} className={i < progress[0] ? 'on' : undefined} />
            ))}
          </span>
        )}
      </div>
      {asking && (
        <div className="prediction" role="group" aria-label="Make a prediction">
          <strong>{asking.question}</strong>
          <div>
            {asking.choices.map((c) => (
              <button key={c.id} type="button" onClick={() => answer.current?.(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {guess && !asking && !running && (
        <p className={`small prediction-result ${guess.choice === guess.prediction.answer ? 'right' : 'wrong'}`}>
          You predicted “{guess.prediction.choices.find((c) => c.id === guess.choice)?.label}”:{' '}
          {guess.choice === guess.prediction.answer ? 'right.' : `it was “${guess.prediction.choices.find((c) => c.id === guess.prediction.answer)?.label}”.`}
        </p>
      )}
      <p className="lesson-caption" aria-live="polite">
        {caption}
      </p>
      {error && <p className="error small">{error}</p>}
    </div>
  )
}
