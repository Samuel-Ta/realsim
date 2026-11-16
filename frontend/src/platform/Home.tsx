// The front door: ask any physics question, browse the subjects, or open a simulation.
// Every number on this page comes from the backend (the curriculum's computed statuses).

import { useEffect, useState } from 'react'
import { getCurriculum, getEngines } from '../api'
import { Grid, Spark, Video } from '../components/ui/icons'
import type { EngineInfo } from './figure'
import type { CurriculumResponse } from './types'
import './Home.css'

export interface SimCard {
  id: string // a 3D family name, or "engine:<name>"
  title: string
  description: string
  kind: '3D lab' | '3D simulation'
  area: string
}

// a picture for each area, drawn in CSS/SVG (no images to download)
const AREA_ART: Record<string, string> = {
  Foundations: '∑',
  Mechanics: '⟳',
  Matter: '◍',
  Waves: '∿',
  Thermal: '♨',
  'Electricity & Magnetism': 'ϟ',
  Light: '◐',
  'Modern Physics': '⚛',
  Electronics: '⏚',
  Space: '✦',
  Applied: '✚',
  Methods: '⌗',
}

const ENGINE_AREA: Record<string, string> = {
  optics: 'Light',
  circuits: 'Electricity & Magnetism',
  fields: 'Electricity & Magnetism',
  pendulum: 'Waves',
  waves: 'Waves',
  orbits: 'Space',
  gas: 'Thermal',
}

const EXAMPLES = [
  'Why does a heavier object not necessarily fall faster than a lighter object?',
  'A 12 V battery is connected across a 4 Ω resistor. What current flows?',
  'Light of frequency 1.0 × 10^15 Hz shines on a metal with a work function of 2.3 eV. What is the stopping potential?',
  'A muon lives 2.2 microseconds at rest. How long does it live when moving at 0.99c?',
  'How much energy is needed to melt 2 kg of ice? The specific latent heat of fusion of ice is 334 kJ/kg.',
]

export function Home({
  llmStatus,
  onAsk,
  onExplore,
  onOpenSim,
  onVideo,
}: {
  llmStatus: string | null
  onAsk: (text: string) => void
  onExplore: (group?: string) => void
  onOpenSim: (id: string) => void
  onVideo: () => void
}) {
  const [question, setQuestion] = useState('')
  const [data, setData] = useState<CurriculumResponse | null>(null)
  const [engines, setEngines] = useState<EngineInfo[]>([])
  useEffect(() => {
    getCurriculum().then(setData).catch(() => setData(null))
    getEngines().then(setEngines).catch(() => setEngines([]))
  }, [])

  const sims: SimCard[] = [
    { id: 'incline', title: 'Incline lab', description: 'A block or ball on a slope: friction, sliding and rolling, with a guided lesson.', kind: '3D lab', area: 'Mechanics' },
    { id: 'falling', title: 'Falling objects', description: 'A vacuum tube against air: does a heavier object fall faster?', kind: '3D lab', area: 'Mechanics' },
    ...engines.map((e) => ({ id: `engine:${e.name}`, title: e.title, description: e.description, kind: '3D simulation' as const, area: ENGINE_AREA[e.name] ?? 'Mechanics' })),
  ]
  const groups = data ? [...new Set(data.branches.map((b) => b.group))] : []
  const s = data?.summary

  return (
    <div className="home">
      <header className="home-top">
        <span className="brand">
          <span className="brand-mark" aria-hidden />
          <span className="brand-name">
            Real<b>Sim</b>
          </span>
        </span>
        <nav>
          <button type="button" onClick={() => onExplore()}>
            <Grid size={16} /> Curriculum
          </button>
          <a href="#sims">Simulations</a>
          <button type="button" onClick={onVideo} aria-label="Real experiment">
            <Video size={16} /> <span className="wide-only">Real experiment</span>
          </button>
        </nav>
      </header>

      <section className="home-hero">
        <div className="hero-glow" aria-hidden>
          <span className="orbit o1" />
          <span className="orbit o2" />
          <span className="orbit o3" />
          <span className="planet" />
          <span className="moon m1" />
          <span className="moon m2" />
        </div>
        <span className="eyebrow">Physics you can see, solve and test</span>
        <h1>
          Ask any physics question.
          <br />
          <span>Watch the answer happen.</span>
        </h1>
        <p className="hero-sub">
          RealSim reads your question, solves it with real physics equations, shows it as a simulation and teaches you the reasoning. The AI only reads and explains: every number is calculated and checked.
        </p>
        <form
          className="hero-ask"
          onSubmit={(e) => {
            e.preventDefault()
            if (question.trim()) onAsk(question.trim())
          }}
        >
          <Spark size={18} className="hero-ask-icon" />
          <input
            aria-label="Ask a physics question"
            placeholder="e.g. Why doesn't a heavier object fall faster?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={!question.trim()}>
            Explore
          </button>
        </form>
        {llmStatus && !llmStatus.startsWith('Checking') && <p className="hero-note">{llmStatus} Numerical problems still work without it.</p>}
        <div className="hero-examples">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => onAsk(ex)}>
              {ex}
            </button>
          ))}
        </div>
      </section>

      <section className="home-section" id="sims">
        <div className="section-head">
          <h2>Simulations</h2>
          <p>Change anything and watch what happens. Each one checks its own physics as it runs.</p>
        </div>
        <div className="sim-grid">
          {sims.map((c) => (
            <button key={c.id} type="button" className={`sim-card area-${slug(c.area)}`} onClick={() => onOpenSim(c.id)}>
              <span className="sim-art" aria-hidden>
                <SimArt id={c.id} />
              </span>
              <span className="sim-meta">
                <span className="sim-kind">{c.kind}</span>
                <b>{c.title}</b>
                <span className="sim-desc">{c.description}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="home-section">
        <div className="section-head">
          <h2>Subjects</h2>
          <p>{s ? `${s.branches} branches of physics, from school to university. Pick one to learn, solve and practise.` : 'Loading the curriculum…'}</p>
        </div>
        <div className="subject-grid">
          {groups.map((g) => {
            const bs = data!.branches.filter((b) => b.group === g)
            const total = bs.reduce((k, b) => k + b.counts.total, 0)
            const ready = bs.reduce((k, b) => k + b.counts.solvable, 0)
            return (
              <button key={g} type="button" className={`subject area-${slug(g)}`} onClick={() => onExplore(g)}>
                <span className="subject-art" aria-hidden>
                  {AREA_ART[g] ?? '•'}
                </span>
                <b>{g}</b>
                <span className="subject-branches">{bs.map((b) => b.title).join(' · ')}</span>
                <span className="subject-bar" aria-label={`${ready} of ${total} sections ready`}>
                  <span style={{ width: `${total ? (100 * ready) / total : 0}%` }} />
                </span>
                <span className="subject-count">
                  {ready} of {total} sections ready
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {s && (
        <section className="home-section home-honest">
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
        </section>
      )}

      <footer className="home-foot">RealSim · physics is computed and checked by code; the AI only reads your question and explains.</footer>
    </div>
  )
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '-')

/** A small animated picture for each simulation, in SVG. */
function SimArt({ id }: { id: string }) {
  switch (id) {
    case 'incline':
      return (
        <svg viewBox="0 0 120 80">
          <polygon points="10,70 110,70 10,20" className="a-solid" />
          <g className="a-slide">
            <rect x="22" y="14" width="14" height="14" rx="2" transform="rotate(26.6 29 21)" className="a-accent" />
          </g>
        </svg>
      )
    case 'falling':
      return (
        <svg viewBox="0 0 120 80">
          <rect x="18" y="6" width="34" height="68" rx="6" className="a-glass" />
          <circle cx="29" cy="20" r="5" className="a-fall a-accent" />
          <circle cx="42" cy="20" r="5" className="a-fall a-warm" />
          <circle cx="78" cy="20" r="5" className="a-fall a-accent" />
          <circle cx="94" cy="20" r="5" className="a-fall-slow a-warm" />
        </svg>
      )
    case 'engine:optics':
      return (
        <svg viewBox="0 0 120 80">
          <line x1="4" y1="40" x2="116" y2="40" className="a-axis" />
          <ellipse cx="60" cy="40" rx="5" ry="30" className="a-glass" />
          <polyline points="10,22 60,22 104,58" className="a-ray" />
          <polyline points="10,22 104,58" className="a-ray dim" />
        </svg>
      )
    case 'engine:circuits':
      return (
        <svg viewBox="0 0 120 80">
          <rect x="16" y="14" width="88" height="52" rx="3" className="a-wire" />
          <rect x="48" y="9" width="24" height="10" className="a-solid" />
          <line x1="16" y1="34" x2="16" y2="46" className="a-cell" />
          <circle r="2.5" className="a-current">
            <animateMotion dur="3s" repeatCount="indefinite" path="M16,66 L16,14 L104,14 L104,66 Z" />
          </circle>
          <circle r="2.5" className="a-current">
            <animateMotion dur="3s" begin="-1.5s" repeatCount="indefinite" path="M16,66 L16,14 L104,14 L104,66 Z" />
          </circle>
        </svg>
      )
    case 'engine:fields':
      return (
        <svg viewBox="0 0 120 80">
          {[-24, -12, 0, 12, 24].map((k) => (
            <path key={k} d={`M38,40 C55,${40 + k * 1.8} 65,${40 + k * 1.8} 82,40`} className="a-field" />
          ))}
          <circle cx="38" cy="40" r="7" className="a-plus" />
          <circle cx="82" cy="40" r="7" className="a-minus" />
        </svg>
      )
    case 'engine:pendulum':
      return (
        <svg viewBox="0 0 120 80">
          <line x1="40" y1="6" x2="80" y2="6" className="a-solid-line" />
          <g className="a-swing">
            <line x1="60" y1="6" x2="60" y2="58" className="a-wire" />
            <circle cx="60" cy="62" r="7" className="a-accent" />
          </g>
        </svg>
      )
    case 'engine:waves':
      return (
        <svg viewBox="0 0 120 80">
          <path d="M8,40 Q22,14 36,40 T64,40 T92,40 T112,40" className="a-wave" />
          <path d="M8,40 Q22,66 36,40 T64,40 T92,40 T112,40" className="a-wave dim" />
        </svg>
      )
    case 'engine:orbits':
      return (
        <svg viewBox="0 0 120 80">
          <ellipse cx="60" cy="40" rx="44" ry="26" className="a-orbit" />
          <circle cx="48" cy="40" r="9" className="a-planet" />
          <circle r="3.5" className="a-accent">
            <animateMotion dur="5s" repeatCount="indefinite" path="M104,40 A44,26 0 1,1 16,40 A44,26 0 1,1 104,40" />
          </circle>
        </svg>
      )
    case 'engine:gas':
      return (
        <svg viewBox="0 0 120 80">
          <rect x="22" y="8" width="76" height="64" rx="4" className="a-glass" />
          {[
            [34, 20, '4s'],
            [70, 30, '3.4s'],
            [50, 56, '4.6s'],
            [86, 58, '3.8s'],
            [40, 44, '5s'],
            [76, 16, '4.2s'],
          ].map(([x, y, d], i) => (
            <circle key={i} cx={x as number} cy={y as number} r="3.5" className="a-warm">
              <animate attributeName="cx" values={`${x};${(x as number) > 60 ? 30 : 90};${x}`} dur={d as string} repeatCount="indefinite" />
              <animate attributeName="cy" values={`${y};${(y as number) > 40 ? 16 : 64};${y}`} dur={`${parseFloat(d as string) * 0.7}s`} repeatCount="indefinite" />
            </circle>
          ))}
        </svg>
      )
    default:
      return <span>•</span>
  }
}
