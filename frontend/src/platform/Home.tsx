// The front door, cinematic: a live 3D showreel of the real simulations (full screen, then framed as
// you scroll), the question bar, a gallery of the labs, how it works, the subjects and honest numbers.
// Every number on this page comes from the backend (computed statuses and the engines' own runs).

import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { useEffect, useRef, useState } from 'react'
import { getCurriculum, getEngines, getEthiopianFigures, runEngine, type TextbookFigure } from '../api'
import { Grid, Spark, Video } from '../components/ui/icons'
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
  { name: 'circuits', title: 'Current divides.', line: 'Kirchhoff’s laws, satisfied at every junction and loop.' },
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

const thumb = (id: string) => `/thumbs/${id.replace('engine:', '')}.jpg`

export function Home({
  llmStatus,
  onAsk,
  onExplore,
  onOpenSim,
  onOpenFigure,
  onVideo,
  covered = false,
}: {
  covered?: boolean // an overlay (a lab, the curriculum, the video check) is open on top: the showreel rests
  llmStatus: string | null
  onAsk: (text: string) => void
  onExplore: (group?: string) => void
  onOpenSim: (id: string, label?: string) => void
  onOpenFigure: (f: TextbookFigure, label: string) => void
  onVideo: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  useSmoothScroll(root)
  useMagnetic(root)
  const cine = useRef<HTMLElement>(null)
  const [question, setQuestion] = useState('')
  const [data, setData] = useState<CurriculumResponse | null>(null)
  const [engines, setEngines] = useState<EngineInfo[]>([])
  const [book, setBook] = useState<{ books: Record<string, string>; credit: string; figures: TextbookFigure[] } | null>(null)
  const [grade, setGrade] = useState(11)
  const [figures, setFigures] = useState<Record<string, Figure>>({})
  const [station, setStation] = useState(0)
  const [speaking, setSpeaking] = useState(false)
  const [touring, setTouring] = useState(false)
  const progress = useRef(0)
  const lastStation = useRef(0)
  const talkTimer = useRef(0)
  const bar = useRef<HTMLDivElement>(null)
  const [heroVisible, setHeroVisible] = useState(true)
  const [onDark, setOnDark] = useState(true)

  useEffect(() => {
    const ctrl = new AbortController()
    getCurriculum().then(setData).catch(() => setData(null))
    getEthiopianFigures().then(setBook).catch(() => setBook(null))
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

  // stop rendering the showreel when it has scrolled away; the header turns light once past the film
  useEffect(() => {
    const el = cine.current
    const scroller = root.current
    if (!el || !scroller) return
    const io = new IntersectionObserver(([e]) => setHeroVisible(e.isIntersecting), { root: scroller, threshold: 0.02 })
    io.observe(el)
    const onScroll = () => setOnDark(scroller.scrollTop < el.offsetHeight - window.innerHeight * 0.55)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      io.disconnect()
      scroller.removeEventListener('scroll', onScroll)
    }
  }, [])

  // choreography, part 1 (once): the opening titles, and the film shrinking into a frame as you scroll
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const scroller = root.current!
        gsap
          .timeline({ defaults: { ease: 'power3.out' } })
          .fromTo('.letterbox', { scaleY: 1 }, { scaleY: 0, duration: 1.6, ease: 'power4.inOut', delay: 0.15 })
          .from('.cine-title .w', { yPercent: 110, opacity: 0, duration: 1.2, stagger: 0.12 }, 0.55)
          .from('.cine-title .fade-in', { y: 18, opacity: 0, duration: 1, stagger: 0.1 }, 1.05)
          .from('.cine-caption, .cine-progress', { opacity: 0, duration: 1 }, 1.4)
        gsap
          .timeline({ scrollTrigger: { trigger: '.cine', scroller, start: 'top top', end: 'bottom bottom', scrub: 0.6 } })
          .to('.cine-title', { yPercent: -35, opacity: 0, ease: 'none', duration: 0.06 }, 0)
          .to('.scroll-cue', { opacity: 0, duration: 0.03 }, 0)
          .fromTo('.cine-screen', { top: 0, left: 0, right: 0, bottom: 0, borderRadius: 0 }, { top: '11vh', left: '6vw', right: '6vw', bottom: '9vh', borderRadius: 28, ease: 'power2.inOut', duration: 0.1 }, 0.9)
          .fromTo('.cine-paper-title', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.05 }, 0.95)
      })
      // the journey: scroll position -> station, lingering at each one (works with reduced motion too)
      ScrollTrigger.create({
        trigger: '.cine',
        scroller: root.current!,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          const n = REEL.length - 1
          const on = self.progress > 0.05 && self.progress < 0.9
          setTouring((t) => (t === on ? t : on))
          const j = Math.min(Math.max((self.progress - 0.06) / 0.82, 0), 1) * n
          const i = Math.floor(j)
          const d = j - i
          const g = d < 0.28 ? 0 : d > 0.72 ? 1 : (d - 0.28) / 0.44
          progress.current = Math.min(n, i + g)
          const near = Math.round(progress.current)
          if (near !== lastStation.current) {
            // a new station: Luna talks for a moment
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
  // part 2: sections rise into view (rebuilt, cleanly, when the curriculum and engines arrive)
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const scroller = root.current!
        gsap.utils.toArray<HTMLElement>('.split').forEach((el) => {
          const split = SplitText.create(el, { type: 'words', mask: 'words' })
          gsap.from(split.words, { yPercent: 115, duration: 1.1, ease: 'power4.out', stagger: 0.045, scrollTrigger: { trigger: el, scroller, start: 'top 86%' } })
        })
        gsap.utils.toArray<HTMLElement>('.reveal').forEach((el) => {
          gsap.from(el, { y: 48, opacity: 0, duration: 1.1, ease: 'power3.out', scrollTrigger: { trigger: el, scroller, start: 'top 88%' } })
        })
        gsap.utils.toArray<HTMLElement>('.stagger').forEach((group) => {
          if (!group.children.length) return
          gsap.from(group.children, { y: 36, opacity: 0, duration: 0.9, ease: 'power3.out', stagger: 0.07, scrollTrigger: { trigger: group, scroller, start: 'top 85%' } })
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
  const stations: Station[] = REEL.map((r) => ({ name: r.name, figure: figures[r.name] ?? null }))
  const curLine = REEL[Math.min(station, REEL.length - 1)]

  return (
    <div className="home" ref={root}>
      <header className={`home-top ${onDark ? 'on-dark' : ''}`}>
        <a className="brand" href="#top" aria-label="RealSim">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">
            Real<b>Sim</b>
          </span>
        </a>
        <nav>
          <a href="#ask">Ask</a>
          <a href="#sims">Simulations</a>
          <button type="button" onClick={() => onExplore()}>
            <Grid size={15} /> <span className="wide-only">Curriculum</span>
          </button>
          <button type="button" onClick={onVideo} aria-label="Real experiment">
            <Video size={15} /> <span className="wide-only">Real experiment</span>
          </button>
        </nav>
      </header>

      {/* the film */}
      <section className={`cine ${touring ? 'touring' : ''}`} ref={cine} id="top" style={{ height: `${(REEL.length + 2) * 100}vh` }}>
        <div className="cine-sticky">
          <div className="cine-paper-title" aria-hidden>
            Real physics, <em>running live.</em>
          </div>
          <div className="cine-screen">
            <LabUniverse stations={stations} progress={progress} paused={!heroVisible || covered} speaking={speaking} />
            <div className="cine-shade" aria-hidden />
            <div className="cine-caption" aria-live="polite" key={curLine.name}>
              <span className="cine-index">{String(station + 1).padStart(2, '0')} / {String(REEL.length).padStart(2, '0')}</span>
              <b>{curLine.title}</b>
              <span>{curLine.line}</span>
              <button type="button" className="cine-open magnetic" onClick={() => onOpenSim(`engine:${curLine.name}`, engines.find((e) => e.name === curLine.name)?.title)}>
                Open this lab →
              </button>
            </div>
            <div className="cine-progress" ref={bar} aria-hidden>
              {REEL.map((r, i) => (
                <span key={r.name} className={i === station ? 'on' : ''} />
              ))}
              <i />
            </div>
          </div>
          <div className="cine-title">
            <span className="eyebrow fade-in">A physics lab that runs in your browser</span>
            <h1>
              <span className="line">
                <span className="w">Physics,</span>
              </span>
              <span className="line">
                <em className="w">made visible.</em>
              </span>
            </h1>
            <p className="fade-in">Ask any question. RealSim solves it with real equations, checks its own answer, and shows it happening in 3D.</p>
            <div className="cine-cta fade-in">
              <a className="btn-cine magnetic" href="#ask">
                Ask a question
              </a>
              <a className="btn-cine ghost magnetic" href="#sims">
                Explore the labs
              </a>
            </div>
          </div>
          <div className="letterbox top" aria-hidden />
          <div className="letterbox bottom" aria-hidden />
          <span className="scroll-cue" aria-hidden>
            Scroll
          </span>
        </div>
      </section>

      {/* ask */}
      <section className="home-ask" id="ask">
        <h2 className="display split">
          Ask it like you’d ask a teacher.
          <br />
          <em>Get the physics, not a guess.</em>
        </h2>
        <form
          className="ask-bar reveal"
          onSubmit={(e) => {
            e.preventDefault()
            if (question.trim()) onAsk(question.trim())
          }}
        >
          <Spark size={18} className="ask-icon" />
          <input aria-label="Ask a physics question" placeholder="e.g. Why doesn’t a heavier object fall faster?" value={question} onChange={(e) => setQuestion(e.target.value)} />
          <button type="submit" className="btn-ink magnetic" disabled={!question.trim()}>
            Explore
          </button>
        </form>
        {llmStatus && !llmStatus.startsWith('Checking') && <p className="ask-note">{llmStatus} Numerical problems still work without it.</p>}
        <div className="ask-examples stagger">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => onAsk(ex)}>
              {ex}
            </button>
          ))}
        </div>
      </section>

      {/* the labs */}
      <section className="home-section" id="sims">
        <div className="section-head reveal">
          <span className="kicker">The labs</span>
          <h2 className="display split">
            Nine experiments. <em>Every one checks itself.</em>
          </h2>
          <p>Change anything and watch what happens. Each simulation tests its own physics as it runs, and shows you the result of every check.</p>
        </div>
        <div className="sim-grid stagger">
          {sims.map((c, i) => (
            <button key={c.id} type="button" className={`sim-card ${i < 2 ? 'wide' : ''}`} onClick={() => onOpenSim(c.id, c.title)}>
              <span className="sim-shot">
                <img src={thumb(c.id)} alt="" decoding="async" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                <span className="sim-kind">{c.kind}</span>
              </span>
              <span className="sim-meta">
                <b>{c.title}</b>
                <span className="sim-desc">{c.description}</span>
                <span className="sim-open">Open the lab →</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* the Ethiopian textbooks, in 3D */}
      {book && (
        <section className="home-section textbook" id="textbook">
          <div className="section-head reveal">
            <span className="kicker">Ethiopian curriculum</span>
            <h2 className="display split">
              Your textbook’s figures, <em>alive in 3D.</em>
            </h2>
            <p>The figures from the Grade 11 and Grade 12 physics textbooks, rebuilt as labs you can run. The numbers come out exactly as in the book, because the physics computes them.</p>
          </div>
          <div className="tb-tabs" role="radiogroup" aria-label="Grade">
            {[11, 12].map((g) => (
              <button key={g} type="button" role="radio" aria-checked={grade === g} className={grade === g ? 'on' : undefined} onClick={() => setGrade(g)}>
                Grade {g}
              </button>
            ))}
          </div>
          <div className="tb-grid">
            {book.figures
              .filter((f) => f.grade === grade)
              .map((f) => {
                const label = `${book.books[f.book].replace(/, Student Textbook.*\((.*)\)/, ' ($1)')} · Figure ${f.figure}`
                return (
                  <button key={f.id} type="button" className="tb-card" onClick={() => onOpenFigure(f, label)}>
                    <span className="tb-shot">
                      <img
                        src={`/thumbs/fig-${f.id}.jpg`}
                        alt=""
                        decoding="async"
                        onError={(e) => {
                          // fall back to the lab's own thumbnail
                          const img = e.currentTarget
                          if (!img.dataset.fallback) {
                            img.dataset.fallback = '1'
                            img.src = thumb(f.lab)
                          } else img.style.visibility = 'hidden'
                        }}
                      />
                      <span className="tb-fig">Fig. {f.figure}</span>
                    </span>
                    <span className="tb-meta">
                      <span className="tb-unit">
                        Grade {f.grade}
                        {f.book === 'g12_2011' ? ' (2011 edition)' : ''} · Unit {f.unit}
                      </span>
                      <b>{f.title}</b>
                    </span>
                  </button>
                )
              })}
          </div>
          <p className="tb-credit">{book.credit}</p>
        </section>
      )}

      {/* how */}
      <section className="home-section how">
        <div className="section-head reveal">
          <span className="kicker">How it works</span>
          <h2 className="display split">
            The AI reads and explains. <em>The physics is code.</em>
          </h2>
        </div>
        <ol className="steps stagger">
          {STEPS.map((st) => (
            <li key={st.n}>
              <span className="step-n">{st.n}</span>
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
        </div>
        <div className="meet-copy reveal">
          <span className="kicker">Your tutor</span>
          <h2 className="display split">
            Meet {TUTOR.name}. <em>She explains, the physics decides.</em>
          </h2>
          <p>{TUTOR.intro}</p>
          <ul className="meet-points">
            <li>Walks you through each lab step by step, and points at the force or the moment she’s talking about.</li>
            <li>Answers your questions out loud, in plain words, using only the numbers the engine computed.</li>
            <li>Asks you to predict first, then shows you what really happens.</li>
          </ul>
          <button type="button" className="btn-ink magnetic" onClick={() => onOpenSim('incline', 'Incline lab')}>
            Take a lesson with {TUTOR.name}
          </button>
        </div>
      </section>

      {/* subjects */}
      <section className="home-section">
        <div className="section-head reveal">
          <span className="kicker">The curriculum</span>
          <h2 className="display split">
            {s ? (
              <>
                {s.branches} branches of physics, <em>school to university.</em>
              </>
            ) : (
              'Loading the curriculum…'
            )}
          </h2>
        </div>
        <div className="subjects stagger">
          {groups.map((g, i) => {
            const bs = data!.branches.filter((b) => b.group === g)
            const total = bs.reduce((k, b) => k + b.counts.total, 0)
            const ready = bs.reduce((k, b) => k + b.counts.solvable, 0)
            return (
              <button key={g} type="button" className="subject" onClick={() => onExplore(g)}>
                <span className="subject-n">{String(i + 1).padStart(2, '0')}</span>
                <span className="subject-name">{g}</span>
                <span className="subject-branches">{bs.map((b) => b.title).join(' · ')}</span>
                <span className="subject-meter" aria-label={`${ready} of ${total} sections ready`}>
                  <i style={{ width: `${total ? (100 * ready) / total : 0}%` }} />
                </span>
                <span className="subject-count">
                  {ready}/{total}
                </span>
                <span className="subject-go" aria-hidden>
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

      <Cursor scope={root} />
      <footer className="home-foot">
        <span className="brand">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">
            Real<b>Sim</b>
          </span>
        </span>
        <span>Physics is computed and checked by code; the AI only reads your question and explains.</span>
        <span className="credits">Studio lighting: Poly Haven (CC0).</span>
      </footer>
    </div>
  )
}
