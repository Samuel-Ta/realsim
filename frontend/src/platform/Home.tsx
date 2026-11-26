// The front door. RealSim answers "why" and "how" questions in physics: the page opens on the question box,
// with Dr. Toby beside it, then a live showreel of questions he answers with films, how an answer works,
// every question he has a film for, the labs to try it yourself, and the other tools.
// Every number on this page comes from the backend (computed statuses and the engines' own runs).
// The previous design is kept in frontend/_backup_pre_lusion/.

import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { useEffect, useRef, useState } from 'react'
import { getCurriculum, getEngines, runEngine, type TextbookFigure } from '../api'
import { TUTOR } from '../tutor'
import { Cursor } from './craft'
import { useMagnetic, useSmoothScroll } from './craftHooks'
import { LabUniverse, type Station } from './LabUniverse'
import { SHORT_LIST, shortForEngine, shortForLab } from '../shorts/catalog'
import { Toby2D } from '../toby/Toby2D'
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

// the showreel: each stop is a question Dr. Toby answers with a film, and a hint of the answer
// (no numbers: those are the engine's)
const REEL: { name: string; line: string }[] = [
  { name: 'optics', line: 'A lens bends light toward its thick middle, so the rays cross and the picture flips.' },
  { name: 'orbits', line: 'It’s falling the whole time. The Earth just curves away underneath it.' },
  { name: 'fields', line: 'Every charge fills the space around it with a field, and the field does the pushing.' },
  { name: 'waves', line: 'Only whole loops fit on the string, so it rings at clear notes.' },
  { name: 'pendulum', line: 'Only the length sets the beat. The weight makes no difference.' },
  { name: 'atwood', line: 'Only the difference in weight pulls, but it has to move both.' },
  { name: 'gas', line: 'Cold molecules move slower and hit the walls more gently.' },
]
const reelFilm = (name: string) => shortForEngine(name)

// questions to start from, shown under the question box
const STARTERS = ['How high could I jump on the Moon?', 'Why does a feather fall as fast as a coin without air?', 'Why don’t satellites fall down?']

const EXAMPLES = [
  'Why doesn’t a heavier object fall faster than a lighter one?',
  'A 12 V battery is connected across a 4 Ω resistor. What current flows?',
  'A muon lives 2.2 microseconds at rest. How long does it live when moving at 0.99c?',
  'How much energy is needed to melt 2 kg of ice? The latent heat of fusion of ice is 334 kJ/kg.',
  'Light of frequency 1.0 × 10^15 Hz shines on a metal with a work function of 2.3 eV. What is the stopping potential?',
]

const STEPS = [
  { n: '01', title: 'Ask', text: 'Type any why or how question, in your own words.' },
  { n: '02', title: 'Watch', text: `${TUTOR.name} answers with a short 3D film. Every number in it comes from the physics engine.` },
  { n: '03', title: 'Experiment', text: 'The film turns into a live lab. Change the setup and see if the answer still holds.' },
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
  onWatch,
  covered = false,
}: {
  covered?: boolean // an overlay (a lab, the curriculum, the video check) is open on top: the showreel rests
  llmStatus: string | null
  onAsk: (text: string) => void
  onExplore: (group?: string) => void
  onOpenSim: (id: string, label?: string) => void
  onOpenFigure?: (f: TextbookFigure, label: string) => void
  onVideo: () => void
  onAskToby: (question: string) => void
  onWatch: (film: string) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  useSmoothScroll(root)
  useMagnetic(root)
  const cine = useRef<HTMLElement>(null)
  const [question, setQuestion] = useState('')
  const [why, setWhy] = useState('')
  const [listening, setListening] = useState(false)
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

  // choreography, part 1 (once): the one page-load moment is the question box arriving, with Dr. Toby;
  // the showreel's frame opens as it scrolls in, then scrolling drives the tour
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const scroller = root.current!
        gsap
          .timeline({ defaults: { ease: 'power4.out' } })
          .from('.hero-label, .hero-input, .hero-row, .hero-starters', { y: 28, opacity: 0, duration: 1.1, stagger: 0.08 }, 0.1)
          .from('.hero-toby', { y: 60, opacity: 0, duration: 1.3 }, 0.25)
          .from('.home-top > *', { y: -16, opacity: 0, duration: 0.9, stagger: 0.06 }, 0.5)
        const intro = SplitText.create('.cine-intro', { type: 'lines', mask: 'lines' })
        gsap
          .timeline({ defaults: { ease: 'power4.out' }, scrollTrigger: { trigger: '.cine', scroller, start: 'top 70%' } })
          .from('.cine-screen', { clipPath: 'inset(8% 6% 8% 6% round 16px)', duration: 1.6, ease: 'power4.inOut' }, 0)
          .from(intro.lines, { yPercent: 110, duration: 1.1, stagger: 0.08 }, 0.35)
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
  // part 2: section headlines rise line by line, and lab pictures open up (rebuilt when the curriculum and engines arrive)
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const scroller = root.current!
        gsap.utils.toArray<HTMLElement>('.split').forEach((el) => {
          const split = SplitText.create(el, { type: 'lines', mask: 'lines' })
          gsap.from(split.lines, { yPercent: 105, duration: 1.2, ease: 'power4.out', stagger: 0.09, scrollTrigger: { trigger: el, scroller, start: 'top 88%' } })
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
  const s = data?.summary
  const stations: Station[] = REEL.map((r) => ({ name: r.name, figure: figures[r.name] ?? null, params: engines.find((e) => e.name === r.name)?.defaults }))
  const curLine = REEL[Math.min(station, REEL.length - 1)]
  const curFilm = reelFilm(curLine.name)
  // "Ask why" and the closing panel scroll up to the question box and put the cursor in it
  const focusAsk = () => document.getElementById('toby-why')?.focus({ preventScroll: true })

  return (
    <div className="home" ref={root}>
      <header className="home-top">
        <a className="brand" href="#top" aria-label="RealSim">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">RealSim</span>
        </a>
        <nav>
          <a className="pill pill-light magnetic wide-only" href="#questions">
            Films
          </a>
          <a className="pill pill-light magnetic wide-only" href="#sims">
            Labs
          </a>
          <a className="pill pill-light magnetic wide-only" href="#more">
            Tools
          </a>
          <a className="pill pill-dark magnetic" href="#top" onClick={focusAsk}>
            Ask a question <Dot />
          </a>
        </nav>
      </header>

      {/* the question box: the student's question is the headline, and Dr. Toby listens */}
      <section className="hero-ask" id="top">
        <form
          className="hero-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (why.trim().length > 2) onAskToby(why.trim())
          }}
        >
          <label htmlFor="toby-why" className="hero-label">
            What do you want to understand?
          </label>
          <textarea
            id="toby-why"
            className="hero-input"
            rows={2}
            value={why}
            maxLength={300}
            placeholder="Why does a pendulum keep perfect time?"
            onChange={(e) => setWhy(e.target.value)}
            onFocus={() => setListening(true)}
            onBlur={() => setListening(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <div className="hero-row">
            <button type="submit" className="pill pill-dark magnetic" disabled={why.trim().length < 3}>
              Ask {TUTOR.name} <Dot />
            </button>
            <p className="hero-sub">He answers with a short 3D film, then hands you the experiment to try.</p>
          </div>
          <div className="hero-starters">
            <span>Try</span>
            {STARTERS.map((q) => (
              <button key={q} type="button" onClick={() => onAskToby(q)}>
                {q}
              </button>
            ))}
          </div>
        </form>
        <div className="hero-toby" aria-hidden>
          <Toby2D listening={listening || why.length > 0} />
        </div>
      </section>

      {/* the showreel: questions Dr. Toby answers with a film, live inside a rounded frame */}
      <section className="cine" ref={cine} style={{ height: `${(REEL.length + 1.5) * 100}vh` }}>
        <div className="cine-sticky">
          <p className="cine-intro">Every answer is a real experiment, running live.</p>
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
              <b className="cine-q">{curFilm?.question}</b>
              <span className="cine-line">{curLine.line}</span>
              <div className="cine-acts">
                {curFilm && (
                  <button type="button" className="pill pill-light magnetic" onClick={() => onWatch(curFilm.id)}>
                    Watch the film <Dot />
                  </button>
                )}
                <button type="button" className="pill pill-ghost magnetic" onClick={() => onOpenSim(`engine:${curLine.name}`, engines.find((e) => e.name === curLine.name)?.title)}>
                  Open the lab
                </button>
              </div>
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

      {/* how an answer works: a real sequence, so the steps are numbered */}
      <section className="home-section how">
        <div className="sec-head">
          <h2 className="t-l split">How it works</h2>
          <p className="t-label">The AI picks the experiment and tells the story. The numbers come from real physics code.</p>
        </div>
        <ol className="how-rows">
          {STEPS.map((st) => (
            <li key={st.n}>
              <span className="row-n">{st.n}</span>
              <b>{st.title}</b>
              <p>{st.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* every question with a film */}
      <section className="home-section" id="questions">
        <div className="sec-head">
          <h2 className="t-l split">Popular questions</h2>
          <p className="t-label">Short films, ready to watch. Got a different question? Ask it at the top.</p>
        </div>
        <ul className="q-list">
          {SHORT_LIST.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => onWatch(f.id)}>
                <svg className="q-play" viewBox="0 0 24 24" width="18" height="18" aria-hidden>
                  <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
                </svg>
                <span className="q-text">{f.question}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* the labs */}
      <section className="home-section" id="sims">
        <div className="sec-head">
          <h2 className="t-l split">Live labs</h2>
          <p className="t-label">{cap(count(sims.length))} experiments you can change. Every result is computed and checked as it runs.</p>
        </div>
        <div className="work-grid">
          {sims.map((c, i) => {
            const q = shortForLab(c.id)?.question
            return (
              <button key={c.id} type="button" className={`work-card ${i < 4 ? 'big' : ''}`} onClick={() => onOpenSim(c.id, c.title)}>
                <span className="work-shot">
                  <img src={thumb(c.id)} alt="" decoding="async" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                  <span className="work-hover" aria-hidden>
                    Open the lab <Dot />
                  </span>
                </span>
                <span className="work-title">{c.title}</span>
                <span className="work-desc">{q ?? c.description}</span>
              </button>
            )
          })}
        </div>
        <button type="button" className="pill pill-outline magnetic lesson-cta" onClick={() => onOpenSim('incline', 'Incline lab')}>
          Take a guided lesson <Dot />
        </button>
      </section>

      {/* everything else RealSim can do */}
      <section className="home-section more" id="more">
        <div className="sec-head">
          <h2 className="t-l split">More ways to learn</h2>
          <p className="t-label">Solve homework, test a real experiment, or follow the syllabus.</p>
        </div>
        <div className="more-grid">
          <form
            className="more-tool more-solve"
            onSubmit={(e) => {
              e.preventDefault()
              if (question.trim()) onAsk(question.trim())
            }}
          >
            <b>Solve a problem</b>
            <p>Paste a homework problem. RealSim reads the numbers and units, solves it step by step, and builds it in 3D.</p>
            <div className="ask-bar">
              <input aria-label="A homework problem" placeholder="A 12 V battery is connected across a 4 Ω resistor. What current flows?" value={question} onChange={(e) => setQuestion(e.target.value)} />
              <button type="submit" className="pill pill-dark magnetic" disabled={!question.trim()}>
                Solve it <Dot />
              </button>
            </div>
            {llmStatus && !llmStatus.startsWith('Checking') && <p className="ask-note">The AI is offline right now. Problems with numbers still work.</p>}
            <div className="more-examples">
              {EXAMPLES.slice(1, 4).map((ex) => (
                <button key={ex} type="button" onClick={() => onAsk(ex)}>
                  {ex}
                </button>
              ))}
            </div>
          </form>
          <button type="button" className="more-tool" onClick={onVideo}>
            <b>Test a real experiment</b>
            <p>Film a ball rolling off a table. RealSim tracks it and measures gravity from your video.</p>
          </button>
          <button type="button" className="more-tool" onClick={() => onExplore()}>
            <b>Follow the syllabus</b>
            <p>{s ? `${cap(count(s.branches))} topics` : 'Every topic'}, from school to university, with explanations, worked examples and practice.</p>
          </button>
        </div>
      </section>

      {/* numbers */}
      {s && (
        <section className="home-section numbers">
          <div>
            <div>
              <b>{SHORT_LIST.length}</b>
              <span>short films</span>
            </div>
            <div>
              <b>{sims.length}</b>
              <span>live labs</span>
            </div>
            <div>
              <b>{s.formulas_verified}</b>
              <span>equations, all checked</span>
            </div>
            <div>
              <b>0</b>
              <span>numbers made up by AI</span>
            </div>
          </div>
        </section>
      )}

      {/* the closing call */}
      <section className="cta">
        <a className="cta-panel" href="#top" onClick={focusAsk}>
          <span className="cta-kicker">Curious about something?</span>
          <span className="cta-title">Ask {TUTOR.name}</span>
        </a>
      </section>

      <Cursor scope={root} />
      <footer className="home-foot">
        <span className="brand">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">RealSim</span>
        </span>
        <span>Every number is computed by physics code, never by AI.</span>
        <span className="credits">Studio lighting: Poly Haven (CC0). Voice: Piper (MIT).</span>
      </footer>
    </div>
  )
}
