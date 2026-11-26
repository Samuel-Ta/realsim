// The teaching engine's runner: plays a lesson (declarative actions) over the 3D stage.
// Lesson-clock actions run in order on their own clock; simulation- and event-clock actions
// fire when playback passes their moment, so pausing or scrubbing never desynchronises them.
// Actions can only reveal, focus, play, freeze or narrate; numbers come from the scene graph.

import { useEffect, useImperativeHandle, useRef, useState, type Dispatch, type PointerEvent, type ReactNode, type Ref, type SetStateAction } from 'react'
import { TUTOR } from '../tutor'
import { askLesson } from '../api'
import type { QA } from '../types'
import type { Prediction, SceneGraph, Step } from '../scene/SceneGraph'
import { LessonError, validateLesson, type EducationalAction } from '../teaching/actions'
import { hush, speak } from '../teaching/speech'
import type { Clock } from '../three/clock'
import { IDLE_BUDDY, INITIAL_VIEW, type BuddyState, type CameraCommand, type ViewState } from '../three/view'
import { Tex } from './ui/controls'
import { Mic, Mute, Play, Send, Sound, Stop } from './ui/icons'

export interface LessonHandle {
  stop: () => void
}

interface Props {
  ref?: Ref<LessonHandle>
  scene: SceneGraph
  family: string
  params: Record<string, number | string>
  clock: Clock
  setView: Dispatch<SetStateAction<ViewState>>
  setCamera: Dispatch<SetStateAction<CameraCommand | null>>
  llmStatus: string | null
  currentStep?: Step // the worked step the lesson is on (shown with its equation)
  intro?: ReactNode // what RealSim understood about the question, above the lesson
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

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

export function LessonPlayer({ ref, scene, family, params, clock, setView, setCamera, llmStatus, currentStep, intro }: Props) {
  const [question, setQuestion] = useState('')
  const [thinking, setThinking] = useState(false)
  const [listening, setListening] = useState(false)
  const [source, setSource] = useState<{ ai: boolean; guards: string[] } | null>(null)
  const [history, setHistory] = useState<QA[]>([])
  const recognition = useRef<Recognition | null>(null)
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

  // Buddy's 3D presence follows the lesson (presentation only)
  const buddy = (patch: Partial<BuddyState>) => setView((v) => ({ ...v, buddy: { ...v.buddy, ...patch } }))

  const stop = () => {
    token.current += 1
    hush()
    setView((v) => ({ ...v, buddy: IDLE_BUDDY }))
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
    buddy({ speaking: true })
    await speak(text, mutedRef.current, () => mine === token.current)
    buddy({ speaking: false })
  }

  const apply = async (a: EducationalAction, mine: number) => {
    const now = performance.now()
    const ms = a.duration * 1000
    switch (a.type) {
      case 'show_scene':
        setView((v) => ({ ...v, focus: null, contact: null }))
        buddy({ active: true, target: null, mode: 'idle' })
        camera(a.params.view ?? 'overview', null, a.duration)
        break
      case 'focus':
        setView((v) => ({ ...v, focus: a.target ?? null }))
        buddy({ target: a.target ?? null, mode: 'point' })
        camera(a.params.view ?? 'object_focus', a.target ?? null, a.duration)
        break
      case 'grow_force':
        // forces need the bodies see-through enough to show the ones acting at the contact
        setView((v) => ({ ...v, revealed: { ...v.revealed, [a.target!]: now }, mode: Math.max(v.mode, 0.7) }))
        buddy({ target: a.target ?? null, mode: 'point' })
        break
      case 'decompose':
        setView((v) => ({ ...v, decompose: { force: a.target!, frame: a.params.frame!, start: now }, focus: a.target ?? null, mode: Math.max(v.mode, 0.8) }))
        camera(a.params.view ?? 'force_focus', a.target ?? null, a.duration)
        buddy({ target: a.target ?? null, mode: 'construct' })
        await wait(2700)
        buddy({ mode: 'point' })
        break
      case 'highlight_contact':
        setView((v) => ({ ...v, contact: a.target ?? null, focus: a.target ?? null }))
        camera(a.params.view ?? 'contact_focus', a.target ?? null, a.duration)
        buddy({ target: a.target ?? null, mode: 'point' })
        break
      case 'buddy_point':
        buddy({ active: true, target: a.target ?? null, mode: 'point' })
        break
      case 'buddy_trace':
        buddy({ active: true, target: a.target ?? null, mode: 'trace' })
        break
      case 'show_equation':
        setView((v) => ({ ...v, equations: [...v.equations.filter((e) => e !== a.target), a.target!] }))
        buddy({ target: 'body', mode: 'idle' })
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
        // its line comes first ("Now watch it go"), then the motion, with event lines as it passes them
        if (a.say) await say(a.say, mine)
        setView((v) => ({ ...v, focus: null, contact: null, decompose: null }))
        buddy({ target: 'body', mode: 'idle' })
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
    if (a.say && a.type !== 'play_motion') await say(a.say, mine)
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

  const start = async (raw: Record<string, unknown>[] = scene.educational.lesson, withPrediction = true) => {
    stop()
    const mine = ++token.current
    setError(null)
    setGuess(null)
    if (withPrediction) setSource(null)
    let actions: EducationalAction[]
    try {
      actions = validateLesson(raw, scene)
    } catch (e) {
      setError(e instanceof LessonError ? `This lesson was rejected: ${e.message}` : String(e))
      return
    }
    setRunning(true)
    setView((v) => ({ ...INITIAL_VIEW, mode: 0, ghost: v.ghost, buddy: { ...IDLE_BUDDY, active: true } }))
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
    const prediction = withPrediction ? scene.educational.predictions.find((p) => p.kind !== 'check') : undefined
    const check = withPrediction ? scene.educational.predictions.find((p) => p.kind === 'check') : undefined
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
        if (g) {
          const verdict = g.choice === g.prediction.answer ? 'You predicted that correctly.' : "That's not what you predicted."
          await say(g.prediction.explanation ? `${verdict} ${g.prediction.explanation}` : `${verdict} The worked solution shows why.`, mine)
        }
      }
      await wait(200)
    }
    if (check && mine === token.current) {
      // the understanding check: the same idea in a new situation, after the lesson
      buddy({ active: true, target: null, mode: 'idle', speaking: true })
      await say(`Check your understanding. ${check.question}`, mine)
      const choice = await askPrediction(check)
      if (mine !== token.current) return
      const verdict = choice === check.answer ? "That's right." : `Not quite: the answer is “${check.choices.find((c) => c.id === check.answer)?.label}”.`
      await say(check.explanation ? `${verdict} ${check.explanation}` : verdict, mine)
    }
    if (mine === token.current) {
      setRunning(false)
      setCaption('')
      buddy({ active: false, target: null, mode: 'idle', speaking: false })
    }
  }
  const guessRef = useRef(guess)
  guessRef.current = guess

  const ask = async (text: string) => {
    const q = text.trim()
    if (!q) return
    stop()
    setThinking(true)
    setQuestion('')
    setCaption('Thinking…')
    try {
      const answer = await askLesson(family, params, q, history)
      setSource({ ai: answer.source === 'ai', guards: answer.guards })
      setHistory((h) => [...h, { question: q, answer: answer.lesson.map((a) => String(a.say ?? '')).filter(Boolean).join(' ') }].slice(-4))
      setThinking(false)
      await start(answer.lesson, false)
    } catch (e) {
      setThinking(false)
      setCaption('')
      setError((e as Error).message)
    }
  }

  const Speech = typeof window !== 'undefined' ? speechCtor() : null
  const micDown = (e: PointerEvent) => {
    e.preventDefault()
    if (!Speech) return
    const rec = new Speech()
    rec.lang = 'en-US'
    rec.interimResults = false
    rec.onresult = (ev) => {
      const said = ev.results[0][0].transcript
      setQuestion(said)
      void ask(said)
    }
    rec.onerror = (ev) => {
      setListening(false)
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') setError(`The microphone didn't work (${ev.error}). You can type instead.`)
    }
    rec.onend = () => setListening(false)
    recognition.current = rec
    setListening(true)
    rec.start()
  }
  const micUp = () => recognition.current?.stop()

  const follow = scene.educational.steps
    .filter((s) => s.key)
    .slice(0, 3)
    .map((s) => `Explain “${s.title.toLowerCase()}”`)
  const right = guess ? guess.choice === guess.prediction.answer : false

  return (
    <div className="tutor">
      {intro}

      <div className="tutor-lesson">
        {running ? (
          <button type="button" className="btn-ghost" onClick={stop}>
            <Stop size={14} /> Stop the lesson
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={() => void start()}>
            <Play size={15} /> Teach me this
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={muted ? 'Turn the voice on' : 'Turn the voice off'}
          title={muted ? 'Voice off' : 'Voice on'}
          onClick={() => {
            mutedRef.current = !muted
            setMuted(!muted)
            if (!muted) hush()
          }}
        >
          {muted ? <Mute /> : <Sound />}
        </button>
      </div>
      {running && progress[1] > 0 && (
        <div className="tutor-progress" aria-label={`Step ${progress[0]} of ${progress[1]}`}>
          <span style={{ transform: `scaleX(${progress[0] / progress[1]})` }} />
        </div>
      )}

      <p className={`tutor-caption ${caption ? '' : 'empty'}`} aria-live="polite">
        {caption || (running ? '' : 'Press “Teach me this” for a guided lesson, or ask me anything about this problem.')}
      </p>

      {asking && (
        <div className="tutor-ask-card" role="group" aria-label="Make a prediction">
          <span className="eyebrow">{asking.kind === 'check' ? 'Check your understanding' : 'Your prediction'}</span>
          <strong>{asking.question}</strong>
          <div className="tutor-choices">
            {asking.choices.map((c) => (
              <button key={c.id} type="button" onClick={() => answer.current?.(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {guess && !asking && !running && (
        <div className={`tutor-result ${right ? 'right' : 'wrong'}`}>
          <b>{right ? 'Right.' : 'Not quite.'}</b> You said “{guess.prediction.choices.find((c) => c.id === guess.choice)?.label}”
          {!right && <>; the answer is “{guess.prediction.choices.find((c) => c.id === guess.prediction.answer)?.label}”</>}.
          {guess.prediction.explanation && <> {guess.prediction.explanation}</>}
        </div>
      )}

      {currentStep && (
        <div className="tutor-step">
          <span className="eyebrow">Now explaining</span>
          <h4>{currentStep.title}</h4>
          {currentStep.equation_tex ? <Tex tex={currentStep.equation_tex} block className="tutor-eq" /> : currentStep.equation && <code>{currentStep.equation}</code>}
          {currentStep.substituted_tex ? (
            <Tex tex={currentStep.substituted_tex} block className="tutor-eq sub" />
          ) : (
            currentStep.substituted && <code className="sub">{currentStep.substituted}</code>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="tutor-history" aria-label="Conversation">
          {history.map((h, i) => (
            <div key={i}>
              <p className="q">{h.question}</p>
              <p className="a">{h.answer}</p>
            </div>
          ))}
        </div>
      )}
      {source && (
        <p className="tiny muted">
          {source.ai ? 'Written by AI, checked by RealSim.' : 'The AI was unavailable, so this is RealSim’s own explanation.'}
          {source.guards.length > 0 && ` RealSim's checks: ${source.guards.join(' ')}`}
        </p>
      )}
      {error && <p className="error tiny">{error}</p>}

      {!running && !thinking && follow.length > 0 && (
        <div className="tutor-follow" aria-label="Suggested questions">
          {follow.map((f) => (
            <button key={f} type="button" disabled={!!llmStatus} onClick={() => void ask(f)}>
              {f}
            </button>
          ))}
        </div>
      )}

      <form
        className="tutor-input"
        onSubmit={(e) => {
          e.preventDefault()
          void ask(question)
        }}
      >
        <input
          aria-label={`Ask ${TUTOR.name} about this problem`}
          placeholder={listening ? 'Listening…' : thinking ? 'Thinking… (the local AI can take ~20 s)' : 'Ask about this experiment…'}
          value={question}
          maxLength={500}
          disabled={thinking}
          onChange={(e) => setQuestion(e.target.value)}
        />
        {Speech && (
          <button
            type="button"
            className={`icon-btn mic ${listening ? 'on' : ''}`}
            aria-label="Hold to ask out loud"
            title="Hold to ask out loud"
            disabled={!!llmStatus || thinking}
            onPointerDown={micDown}
            onPointerUp={micUp}
            onPointerLeave={micUp}
          >
            <Mic />
          </button>
        )}
        <button type="submit" className="icon-btn send" aria-label="Ask" disabled={!question.trim() || thinking || !!llmStatus}>
          <Send />
        </button>
      </form>
    </div>
  )
}
