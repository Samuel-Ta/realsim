// The front door, in a Lusion-style layout: a light canvas, a live 3D showreel of the real simulations
// set inside a rounded dark frame, oversized sans-serif headlines, and editorial sections below.
// Every number on this page comes from the backend (computed statuses and the engines' own runs).
// The previous design is kept in frontend/_backup_pre_lusion/.

import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { useEffect, useRef, useState } from 'react'
import { getCurriculum, getEngines, runEngine, type TextbookFigure } from '../api'
import { Video } from '../components/ui/icons'
import { TUTOR } from '../tutor'
import { Cursor } from './craft'
import { useMagnetic, useSmoothScroll } from './craftHooks'
import { LabUniverse, type Station } from './LabUniverse'
import { LunaPortrait } from './LunaPortrait'
import type { EngineInfo, Figure } from './figure'
import type { CurriculumResponse } from './types'
import './Home.css'

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText)

export interface SimCard {
  id: string // a 3D family name, or "engine:<name>"
  title: string
  description: string
  kind: '3D lab' | '3D simulation'
}

// the showreel: which engines, and one line each about what the scene shows (no numbers: those are the engine's)
const REEL: { name: string; title: string; line: string }[] = [
  { name: 'optics', title: 'Light bends.', line: 'Rays traced through a lens, checked against the lens equation.' },
  { name: 'orbits', title: 'Gravity curves.', line: 'An orbit integrated step by step, checked with Kepler’s laws.' },
  { name: 'fields', title: 'Fields flow.', line: 'The field of two charges, checked with Gauss’s law.' },
  { name: 'waves', title: 'Strings sing.', line: 'Two travelling waves adding up to a standing wave.' },
  { name: 'pendulum', title: 'Time swings.', line: 'The exact period at any amplitude, not just small swings.' },
  { name: 'atwood', title: 'Weights race.', line: 'Two masses over one pulley: the acceleration from Newton’s second law.' },
  { name: 'gas', title: 'Heat moves.', line: 'Molecules colliding; pressure measured on the walls.' },
]

const EXAMPLES = [
  'Why doesn’t a heavier object fall faster than a lighter one?',
  'A 12 V battery is connected across a 4 Ω resistor. What current flows?',
  'A muon lives 2.2 microseconds at rest. How long does it live when moving at 0.99c?',
  'How much energy is needed to melt 2 kg of ice? The latent heat of fusion of ice is 334 kJ/kg.',
  'Light of frequency 1.0 × 10^15 Hz shines on a metal with a work function of 2.3 eV. What is the stopping potential?',
]

const STEPS = [
  { n: '01', title: 'Read', text: 'Type a question in your own words. RealSim finds the physics in it and every number you gave, with its unit.' },
  { n: '02', title: 'Solve', text: 'Validated equations and simulation engines compute the answer, then check it themselves: units, conservation laws, known results.' },
  { n: '03', title: 'See', text: `A 3D lab shows it happening. ${TUTOR.name}, the tutor, explains why, using only the numbers the physics produced.` },
]

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen']
const count = (n: number) => NUMBER_WORDS[n] ?? String(n)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const thumb = (id: string) => `/thumbs/${id.replace('engine:', '')}.jpg`

/** Text that scrambles through random characters before settling, like igloo.inc's labels. */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_-+<>'
function Scramble({ text }: { text: string }) {
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(text)
      return
    }
    let frame = 0
    const total = 18
    const id = window.setInterval(() => {
      frame++
      const done = Math.floor((frame / total) * text.length)
      setShown(text.split('').map((c, i) => (i < done || c === ' ' ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(''))
      if (frame >= total) {
        window.clearInterval(id)
        setShown(text)
      }
    }, 32)
    return () => window.clearInterval(id)
  }, [text])
  return <>{shown}</>
}

/** The small dot that sits inside Lusion-style pill buttons. */
const Dot = () => <i className="pill-dot" aria-hidden />

export function Home({
  llmStatus,
  onAsk,
  onExplore,
  onOpenSim,
  onVideo,
  onAskToby,
  covered = false,
}: {
  covered?: boolean // an overlay (a lab, the curriculum, the video check) is open on top: the showreel rests
  llmStatus: string | null
  onAsk: (text: string) => void
  onExplore: (group?: string) => void
  onOpenSim: (id: string, label?: string) => void
  onOpenFigure?: (f: TextbookFigure, label: string) => void
  onVideo: () => void
  onAskToby?: (question: string) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  useSmoothScroll(root)
  useMagnetic(root)
  const cine = useRef<HTMLElement>(null)
  const [question, setQuestion] = useState('')
  const [why, setWhy] = useState('')
  const [data, setData] = useState<CurriculumResponse | null>(null)
  const [engines, setEngines] = useState<EngineInfo[]>([])
  const [figures, setFigures] = useState<Record<string, Figure>>({})
  const [station, setStation] = useState(0)
  const [speaking, setSpeaking] = useState(false)
  const progress = useRef(0)
  const lastStation = useRef(0)
  const talkTimer = useRef(0)
  const bar = useRef<HTMLDivElement>(null)
  const [heroVisible, setHeroVisible] = useState(true)

  useEffect(() => {
    const ctrl = new AbortController()
    getCurriculum().then(setData).catch(() => setData(null))
    getEngines()
      .then((list) => {
        if (ctrl.signal.aborted) return
        setEngines(list)
        // the showreel runs each engine once with its own defaults; each scene joins the reel as soon as it's ready
        const done: Record<string, Figure> = {}
        for (const r of REEL) {
          const e = list.find((x) => x.name === r.name)
          if (!e) continue
          runEngine(e.name, e.defaults, ctrl.signal)
            .then((figure) => {
              done[r.name] = figure
              setFigures({ ...done })
            })
            .catch(() => undefined)
        }
      })
      .catch(() => setEngines([]))
    return () => ctrl.abort()
  }, [])

  // stop rendering the showreel when it has scrolled away
  useEffect(() => {
    const el = cine.current
    const scroller = root.current
    if (!el || !scroller) return
    const io = new IntersectionObserver(([e]) => setHeroVisible(e.isIntersecting), { root: scroller, threshold: 0.02 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // choreography, part 1 (once): the intro statement and the frame opening, then the scroll-driven tour
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const intro = SplitText.create('.cine-intro', { type: 'lines', mask: 'lines' })
        gsap
          .timeline({ defaults: { ease: 'power4.out' } })
          .from('.cine-screen', { clipPath: 'inset(8% 6% 8% 6% round 16px)', duration: 1.6, ease: 'power4.inOut' }, 0)
          .from(intro.lines, { yPercent: 110, duration: 1.1, stagger: 0.08 }, 0.35)
          .from('.home-top > *', { y: -16, opacity: 0, duration: 0.9, stagger: 0.06 }, 0.5)
          .from('.cine-progress, .cine-marks', { opacity: 0, y: 14, duration: 1 }, 0.9) // the caption has its own CSS entrance
      })
      // the journey: scroll position -> station, lingering at each one (works with reduced motion too)
      ScrollTrigger.create({
        trigger: '.cine',
        scroller: root.current!,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          const n = REEL.length - 1
          const j = Math.min(Math.max((self.progress - 0.04) / 0.86, 0), 1) * n
          const i = Math.floor(j)
          const d = j - i
          const g = d < 0.28 ? 0 : d > 0.72 ? 1 : (d - 0.28) / 0.44
          progress.current = Math.min(n, i + g)
          const near = Math.round(progress.current)
          if (near !== lastStation.current) {
            // a new station: the tutor talks for a moment
            lastStation.current = near
            setStation(near)
            setSpeaking(true)
            clearTimeout(talkTimer.current)
            talkTimer.current = window.setTimeout(() => setSpeaking(false), 1800)
          }
          bar.current?.style.setProperty('--p', String(j / n))
        },
      })
    },
    { scope: root },
  )
  // part 2: headlines rise line by line, blocks fade up (rebuilt when the curriculum and engines arrive)
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const scroller = root.current!
        gsap.utils.toArray<HTMLElement>('.split').forEach((el) => {
          const split = SplitText.create(el, { type: 'lines', mask: 'lines' })
          gsap.from(split.lines, { yPercent: 105, duration: 1.2, ease: 'power4.out', stagger: 0.09, scrollTrigger: { trigger: el, scroller, start: 'top 88%' } })
        })
        gsap.utils.toArray<HTMLElement>('.reveal').forEach((el) => {
          gsap.from(el, { y: 40, opacity: 0, duration: 1.1, ease: 'power3.out', scrollTrigger: { trigger: el, scroller, start: 'top 90%' } })
        })
        gsap.utils.toArray<HTMLElement>('.stagger').forEach((group) => {
          if (!group.children.length) return
          gsap.from(group.children, { y: 40, opacity: 0, duration: 1, ease: 'power3.out', stagger: 0.08, scrollTrigger: { trigger: group, scroller, start: 'top 88%' } })
        })
        // work images open up from a smaller rounded mask as they enter, like Lusion's project grid
        gsap.utils.toArray<HTMLElement>('.work-shot').forEach((el) => {
          gsap.from(el, { clipPath: 'inset(6% 6% 6% 6% round 16px)', duration: 1.3, ease: 'power3.out', scrollTrigger: { trigger: el, scroller, start: 'top 92%' } })
        })
        ScrollTrigger.refresh()
      })
    },
    { scope: root, dependencies: [data !== null, engines.length], revertOnUpdate: true },
  )

  const sims: SimCard[] = [
    { id: 'incline', title: 'Incline lab', description: 'A block or ball on a slope: friction, sliding and rolling, with a guided lesson.', kind: '3D lab' },
    { id: 'falling', title: 'Falling objects', description: 'A vacuum tube against air: does a heavier object fall faster?', kind: '3D lab' },
    ...engines.map((e) => ({ id: `engine:${e.name}`, title: e.title, description: e.description, kind: '3D simulation' as const })),
  ]
  const groups = data ? [...new Set(data.branches.map((b) => b.group))] : []
  const s = data?.summary
  const stations: Station[] = REEL.map((r) => ({ name: r.name, figure: figures[r.name] ?? null, params: engines.find((e) => e.name === r.name)?.defaults }))
  const curLine = REEL[Math.min(station, REEL.length - 1)]

  return (
    <div className="home" ref={root}>
      <header className="home-top">
        <a className="brand" href="#top" aria-label="RealSim">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">RealSim</span>
        </a>
        <nav>
          <a className="pill pill-light magnetic wide-only" href="#sims">
            Labs
          </a>
          <button type="button" className="pill pill-light magnetic wide-only" onClick={() => onExplore()}>
            Curriculum
          </button>
          <button type="button" className="pill pill-round magnetic" onClick={onVideo} aria-label="Real experiment" title="Check a real experiment">
            <Video size={15} />
          </button>
          <a className="pill pill-dark magnetic" href="#ask">
            Ask a question <Dot />
          </a>
        </nav>
      </header>

      {/* the film: a live tour of the labs inside a rounded frame */}
      <section className="cine" ref={cine} id="top" style={{ height: `${(REEL.length + 1.5) * 100}vh` }}>
        <div className="cine-sticky">
          <p className="cine-intro">We turn physics questions into live 3D experiments that solve, check and show every answer.</p>
          <div className="cine-screen">
            <LabUniverse stations={stations} progress={progress} paused={!heroVisible || covered} speaking={speaking} />
            <div className="cine-shade" aria-hidden />
            <div className="cine-hud" aria-hidden>
              <i className="hud-corner tl" />
              <i className="hud-corner tr" />
              <i className="hud-corner bl" />
              <i className="hud-corner br" />
              <span className="hud-tl">
                ////// <Scramble text={`LAB_${String(station + 1).padStart(2, '0')}`} />
                <br />
                <Scramble text={curLine.name.toUpperCase()} />
              </span>
              <span className="hud-tr">
                <Scramble text={figures[curLine.name] ? 'ENGINE: LIVE' : 'ENGINE: LOADING'} />
                <br />
                <Scramble text="PHYSICS: COMPUTED" />
              </span>
            </div>
            <div className="cine-caption" aria-live="polite" key={curLine.name}>
              <span className="cine-index">
                {String(station + 1).padStart(2, '0')} / {String(REEL.length).padStart(2, '0')}
              </span>
              <b>{curLine.title}</b>
              <span className="cine-line">{curLine.line}</span>
              <button type="button" className="pill pill-light magnetic" onClick={() => onOpenSim(`engine:${curLine.name}`, engines.find((e) => e.name === curLine.name)?.title)}>
                Open this lab <Dot />
              </button>

            </div>
            <div className="cine-progress" ref={bar} aria-hidden>
              {REEL.map((r, i) => (
                <span key={r.name} className={i === station ? 'on' : ''} />
              ))}
            </div>
          </div>
          <div className="cine-marks" aria-hidden>
            <span>+</span>
            <span>+</span>
            <span className="cine-cue">Scroll to explore</span>
            <span>+</span>
            <span>+</span>
          </div>
        </div>
      </section>

      {/* the statement */}
      <section className="statement">
        <h1 className="t-xl split">
          <span className="indent">Physics,</span>
          <br />
          made visible
        </h1>
        <div className="statement-side reveal">
          <p className="t-lead">Ask any question. RealSim solves it with real equations, checks its own answer, and shows it happening in 3D, right in your browser.</p>
          <div className="pill-row">
            <a className="pill pill-dark magnetic" href="#ask">
              Ask a question <Dot />
            </a>
            <a className="pill pill-outline magnetic" href="#sims">
              Explore the labs
            </a>
          </div>
        </div>
      </section>

      {/* ask */}
      <section className="home-section home-ask" id="ask">
        <div className="sec-head">
          <h2 className="t-l split">Ask it like you’d ask a teacher</h2>
          <p className="t-label reveal">Get the physics, not a guess. Every number in the answer comes from the equations.</p>
        </div>
        <form
          className="ask-bar reveal"
          onSubmit={(e) => {
            e.preventDefault()
            if (question.trim()) onAsk(question.trim())
          }}
        >
          <input aria-label="Ask a physics question" placeholder="Why doesn’t a heavier object fall faster?" value={question} onChange={(e) => setQuestion(e.target.value)} />
          <button type="submit" className="pill pill-dark magnetic" disabled={!question.trim()}>
            Solve it <Dot />
          </button>
        </form>
        {llmStatus && !llmStatus.startsWith('Checking') && <p className="ask-note">{llmStatus} Numerical problems still work without it.</p>}
        <div className="ask-list">
          <span className="t-label">Or try one of these</span>
          <ol className="stagger">
            {EXAMPLES.map((ex, i) => (
              <li key={ex}>
                <button type="button" onClick={() => onAsk(ex)}>
                  <span className="row-n">{String(i + 1).padStart(2, '0')}</span>
                  <span className="row-text">{ex}</span>
                  <span className="row-go" aria-hidden>
                    →
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* the labs */}
      <section className="home-section" id="sims">
        <div className="sec-head">
          <h2 className="t-l split">The labs</h2>
          <p className="t-label reveal">
            {cap(count(sims.length))} experiments. Change anything and watch what happens: each one tests its own physics as it runs.
          </p>
        </div>
        <div className="work-grid">
          {sims.map((c, i) => (
            <button key={c.id} type="button" className={`work-card ${i < 4 ? 'big' : ''}`} onClick={() => onOpenSim(c.id, c.title)}>
              <span className="work-shot">
                <img src={thumb(c.id)} alt="" decoding="async" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                <span className="work-hover" aria-hidden>
                  Open the lab <Dot />
                </span>
              </span>
              <span className="work-label">
                {c.kind} • {c.id.startsWith('engine:') ? 'Live engine' : 'Guided lesson'}
              </span>
              <span className="work-title">{c.title}</span>
              <span className="work-desc">{c.description}</span>
            </button>
          ))}
        </div>
      </section>

      {/* how */}
      <section className="home-section how">
        <div className="sec-head">
          <h2 className="t-l split">How it works</h2>
          <p className="t-label reveal">The AI reads and explains. The physics is code.</p>
        </div>
        <ol className="how-rows stagger">
          {STEPS.map((st) => (
            <li key={st.n}>
              <span className="row-n">{st.n}</span>
              <b>{st.title}</b>
              <p>{st.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* the tutor */}
      <section className="home-section meet">
        <div className="meet-art reveal">
          <LunaPortrait paused={covered} />
          <span className="meet-tag">Your tutor</span>
        </div>
        <div className="meet-copy">
          <h2 className="t-l split">Meet {TUTOR.name.replace(/ /g, "\u00a0")}</h2>
          <p className="t-lead reveal">He explains. The physics decides. {TUTOR.intro}</p>
          <ul className="meet-points stagger">
            <li>Walks you through each lab step by step, and points at the force or the moment he’s talking about.</li>
            <li>Answers your questions out loud, in plain words, using only the numbers the engine computed.</li>
            <li>Asks you to predict first, then shows you what really happens.</li>
          </ul>
          {onAskToby && (
            <form
              className="toby-ask"
              onSubmit={(e) => {
                e.preventDefault()
                if (why.trim().length > 2) onAskToby(why.trim())
              }}
            >
              <label htmlFor="toby-why" className="t-label">
                Ask {TUTOR.name} a “why” question. He answers with a short film.
              </label>
              <div>
                <input id="toby-why" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} placeholder="Why does a longer pendulum swing slower?" />
                <button type="submit" className="pill pill-dark magnetic" disabled={why.trim().length < 3}>
                  Ask {TUTOR.name} <Dot />
                </button>
              </div>
            </form>
          )}
          <button type="button" className="pill magnetic" onClick={() => onOpenSim('incline', 'Incline lab')}>
            Take a lesson with {TUTOR.name} <Dot />
          </button>
        </div>
      </section>

      {/* subjects */}
      <section className="home-section">
        <div className="sec-head">
          <h2 className="t-l split">The curriculum</h2>
          <p className="t-label reveal">{s ? `${cap(count(s.branches))} branches of physics, from school to university.` : 'Loading the curriculum…'}</p>
        </div>
        <div className="subjects stagger">
          {groups.map((g, i) => {
            const bs = data!.branches.filter((b) => b.group === g)
            const total = bs.reduce((k, b) => k + b.counts.total, 0)
            const ready = bs.reduce((k, b) => k + b.counts.solvable, 0)
            return (
              <button key={g} type="button" className="subject" onClick={() => onExplore(g)}>
                <span className="row-n">{String(i + 1).padStart(2, '0')}</span>
                <span className="subject-name">{g}</span>
                <span className="subject-branches">{bs.map((b) => b.title).join(' · ')}</span>
                <span className="subject-meter" aria-label={`${ready} of ${total} sections ready`}>
                  <i style={{ width: `${total ? (100 * ready) / total : 0}%` }} />
                </span>
                <span className="subject-count">
                  {ready}/{total}
                </span>
                <span className="row-go" aria-hidden>
                  →
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* numbers */}
      {s && (
        <section className="home-section numbers">
          <div className="stagger">
            <div>
              <b>{s.formulas_verified}</b>
              <span>equations, each checked for units and against worked answers</span>
            </div>
            <div>
              <b>{s.counts.solvable}</b>
              <span>of {s.sections} curriculum sections solvable today</span>
            </div>
            <div>
              <b>{s.counts['fully integrated']}</b>
              <span>sections with everything: explanation, solver, simulation, worked solutions and practice</span>
            </div>
            <div>
              <b>0</b>
              <span>numbers made up by the AI</span>
            </div>
          </div>
        </section>
      )}

      {/* the closing call, like Lusion's "Let's work together" panel */}
      <section className="cta">
        <a className="cta-panel" href="#ask">
          <span className="t-label">Got a physics question?</span>
          <span className="cta-title">
            Let’s work it out <span className="cta-arrow">→</span>
          </span>
        </a>
      </section>

      <Cursor scope={root} />
      <footer className="home-foot">
        <span className="brand">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">RealSim</span>
        </span>
        <span>Physics is computed and checked by code; the AI only reads your question and explains.</span>
        <span className="credits">Studio lighting: Poly Haven (CC0). Dr. Toby 3D model made with Tripo AI (CC BY 4.0).</span>
      </footer>
    </div>
  )
}
