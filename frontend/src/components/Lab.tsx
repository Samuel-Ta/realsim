// The RealSim workspace: the 3D stage fills the screen; the tutor, the experiment controls, the
// playback dock and the information sheet float over it. The solving logic is unchanged: inputs are
// debounced, cancellable and versioned, and every scene is frozen before anything reads it.

import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { ApiError, getFamilies, readProblem, solveFamily } from '../api'
import type { ComparisonCard, FamilyInfo, LearningPlan, QuestionAnalysis, SceneGraph } from '../scene/SceneGraph'
import { createClock } from '../three/clock'
import { Stage } from '../three/Stage'
import { deepFreeze } from '../three/truth/visualTruth'
import { INITIAL_VIEW, type CameraCommand, type ViewState } from '../three/view'
import { MODES, type QualityTier, type VisualMode } from '../three/visualConfig'
import { LessonPlayer, type LessonHandle } from './LessonPlayer'
import { FloatPanel } from './ui/controls'
import { Camera, Close, Focus, Grid, Settings, Sliders, Spark, Video } from './ui/icons'
import { SolutionView } from '../platform/SolutionView'
import type { FormulaAnswer } from '../platform/types'
import { Dock, type SheetTab } from './workspace/Dock'
import { ExperimentPanel } from './workspace/ExperimentPanel'
import { InfoSheet } from './workspace/InfoSheet'
import { TUTOR } from '../tutor'
import { shortForLab } from '../shorts/catalog'
import './Lab.css'

// the narrated, cut-open explanation, played over the stage
const Explainer = lazy(() => import('../shorts/ShortPlayer'))
import './Workspace.css'

type Params = Record<string, number | string>

const FALLBACK_KEYS = ['a0', 'f_holds', 'f_rolls', 'f_slides_down', 'N', 't_bottom', 'v_bottom', 't_stop', 'd_stop', 'angle_crit']
const wide = () => typeof window === 'undefined' || window.matchMedia('(min-width: 900px)').matches

/** What the rest of the app (the curriculum explorer) can ask the lab to do. */
export interface LabHandle {
  ask: (text: string) => void
  openFamily: (family: string) => void
}

export default function Lab({
  ref,
  llmStatus,
  onVideo,
  onExplore,
  onHome,
  active = true,
}: {
  ref?: Ref<LabHandle>
  llmStatus: string | null
  onVideo: () => void
  onExplore: (sectionId?: string) => void
  onHome?: () => void
  active?: boolean // false while the homepage covers the lab: the 3D stage isn't rendered at all
}) {
  const [families, setFamilies] = useState<FamilyInfo[]>([])
  const [family, setFamily] = useState('incline')
  // which lab's explainer is playing: it shows only in that lab, and only while the lab is on screen
  const [explaining, setExplaining] = useState<string | null>(null)
  const explainer = shortForLab(family)
  const [params, setParams] = useState<Params | null>(null)
  const [scene, setScene] = useState<SceneGraph | null>(null)
  const [ghost, setGhost] = useState<SceneGraph | null>(null)
  const [card, setCard] = useState<ComparisonCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState<string | null>(null)
  const [understood, setUnderstood] = useState<{ analysis: QuestionAnalysis; plan: LearningPlan } | null>(null)
  const [formula, setFormula] = useState<{ answer: FormulaAnswer; question: string } | null>(null)
  const [view, setView] = useState<ViewState>(INITIAL_VIEW)
  const [camera, setCamera] = useState<CameraCommand | null>(null)
  const [driving, setDriving] = useState(true)
  const [quality, setQuality] = useState<QualityTier>('high')
  const [mode, setMode] = useState<VisualMode>('physical')
  const [now, setNow] = useState(0)
  // workspace layout (presentation only)
  const [tutorOpen, setTutorOpen] = useState(wide)
  const [expOpen, setExpOpen] = useState(wide)
  const [tab, setTab] = useState<SheetTab | null>(null)
  const [focus, setFocus] = useState(false)
  const [menu, setMenu] = useState<'examples' | 'display' | null>(null)
  const clock = useMemo(() => createClock(), [])
  const version = useRef(0)
  const solvedParams = useRef<Params | null>(null)
  const lesson = useRef<LessonHandle>(null)
  const sceneRef = useRef<SceneGraph | null>(null)
  sceneRef.current = scene
  const modeAnim = useRef(0)
  const [vw, setVw] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth))
  useEffect(() => {
    const onResize = () => setVw(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  // the dock's real height (it wraps on narrow screens): panels, sheet and labels sit above it
  const wsRef = useRef<HTMLDivElement>(null)
  const [dockH, setDockH] = useState(108)
  useEffect(() => {
    const dock = wsRef.current?.querySelector<HTMLElement>('.dock')
    if (!dock) return
    const ro = new ResizeObserver(() => setDockH(Math.round(dock.getBoundingClientRect().height)))
    ro.observe(dock)
    return () => ro.disconnect()
  }, [scene !== null]) // eslint-disable-line react-hooks/exhaustive-deps
  // on a small screen the panels are drawers in the same place: one at a time
  const small = vw < 900
  const openTutor = (o: boolean) => {
    setTutorOpen(o)
    if (o && small) setExpOpen(false)
  }
  const openExp = (o: boolean) => {
    setExpOpen(o)
    if (o && small) setTutorOpen(false)
  }
  // if both were open when the window narrowed, the tutor wins
  const expShown = expOpen && !(small && tutorOpen)

  // the readout follows the clock ~15 times a second (the 3D view itself runs every frame)
  useEffect(() => {
    const id = setInterval(() => setNow(clock.t), 66)
    return () => clearInterval(id)
  }, [clock])

  useEffect(() => {
    getFamilies()
      .then((f) => {
        setFamilies(f)
        const inc = f.find((x) => x.name === 'incline') ?? f[0]
        if (inc) setParams(inc.defaults)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  // Solve whenever the inputs change: debounced, cancellable, and versioned so a slow
  // answer to an older request can never replace a newer one.
  useEffect(() => {
    if (!params) return
    const ctrl = new AbortController()
    const v = ++version.current
    const previous = solvedParams.current
    const timer = setTimeout(() => {
      solveFamily(family, params, v, previous, ctrl.signal)
        .then((r) => {
          if (r.version !== version.current) return
          if (sceneRef.current && previous) setGhost(sceneRef.current)
          setScene(deepFreeze(r.scene)) // the renderer and lessons get read-only physics
          setCard(r.comparison)
          setError(null)
          solvedParams.current = r.params
          clock.end = r.scene.timeline?.t_end ?? 0
          clock.seek(0)
          clock.pause()
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setError(e.message)
        })
    }, 140)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [family, params, clock])

  // Focus mode: Escape brings the workspace back; F toggles it (outside text fields)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, select')
      if (e.key === 'Escape') {
        setFocus(false)
        setMenu(null)
      } else if (!typing && (e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) setFocus((f) => !f)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onUserCamera = useCallback(() => setDriving(false), [])

  // requests from the curriculum explorer: ask a question here, or open a simulation family
  useImperativeHandle(ref, () => ({
    ask: (text: string) => {
      setProblem(text)
      void read(text)
    },
    openFamily: (name: string) => {
      const f = families.find((x) => x.name === name)
      if (!f) return
      lesson.current?.stop()
      setFormula(null)
      solvedParams.current = null
      setGhost(null)
      setCard(null)
      setUnderstood(null)
      setFamily(f.name)
      setParams(f.defaults)
    },
  }))

  // the reader's note fades after a while (the assumptions stay in Overview and the tutor)
  useEffect(() => {
    if (!readNote) return
    const id = setTimeout(() => setReadNote(null), 9000)
    return () => clearTimeout(id)
  }, [readNote])

  // the view blend glides to the chosen mode (the scene blends materials, forces and labels along the way)
  const goMode = (target: number) => {
    const from = view.mode
    const t0 = performance.now()
    const id = ++modeAnim.current
    const tick = () => {
      if (id !== modeAnim.current) return
      const u = Math.min(1, (performance.now() - t0) / 650)
      const e = u * u * (3 - 2 * u)
      setView((v) => ({ ...v, mode: from + (target - from) * e, allForces: true, scanAt: u === 0 ? performance.now() : v.scanAt }))
      if (u < 1) requestAnimationFrame(tick)
    }
    setView((v) => ({ ...v, scanAt: performance.now() }))
    requestAnimationFrame(tick)
  }

  const read = async (text = problem) => {
    if (!text.trim()) return
    setReading(true)
    setReadNote(null)
    setError(null)
    setMenu(null)
    try {
      const r = await readProblem(text)
      if (!r.supported) {
        setReadNote(`RealSim can't solve that kind of problem yet: ${r.reason}`)
        return
      }
      if (r.kind === 'formula') {
        // worked out by the formula engine: a worked solution, not a 3D scene
        lesson.current?.stop()
        setFormula({ answer: r as unknown as FormulaAnswer, question: text })
        return
      }
      setFormula(null)
      lesson.current?.stop()
      setUnderstood(r.analysis && r.plan ? { analysis: r.analysis, plan: r.plan } : null)
      solvedParams.current = null // a new problem: no ghost
      setGhost(null)
      setCard(null)
      setFamily(r.family!)
      setParams(r.params!)
      if (wide()) setTutorOpen(true)
      const notes = []
      if (r.assumed?.length) notes.push(`Assumed (not in the problem): ${r.assumed.map((a) => labelOf(families, r.family!, a)).join(', ')}.`)
      if (r.dropped?.length) notes.push(`Ignored values the problem doesn't state: ${r.dropped.join(', ')}.`)
      setReadNote(notes.join(' ') || null)
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : String(e))
    } finally {
      setReading(false)
    }
  }

  const fam = families.find((f) => f.name === family)
  const keyed = scene?.educational.results.filter((q) => q.key).map((q) => q.id) ?? []
  const keyIds = keyed.length ? keyed : FALLBACK_KEYS.filter((k) => scene?.educational.results.some((q) => q.id === k))
  const currentStep = view.equations.length ? scene?.educational.steps.find((s) => s.id === view.equations.at(-1)) : undefined
  const tabs: { id: SheetTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'measurements', label: 'Measurements' },
    { id: 'solution', label: 'Worked solution' },
    ...(scene?.educational.graphs.length ? [{ id: 'graphs' as const, label: 'Graphs' }] : []),
    { id: 'validation', label: 'Validation' },
    { id: 'legend', label: 'Legend' },
  ]
  const checksOk = scene ? scene.checks.every((c) => c.ok) : true
  // what the floating interface covers, so the stage frames the scene in the free area (mirrors Workspace.css)
  const desktop = vw >= 900
  const panelW = (vw <= 1280 ? 300 : 340) + 16
  const inset = focus
    ? { left: 0, right: 0, top: 0, bottom: dockH + 14 }
    : {
        left: desktop && tutorOpen ? panelW : 0,
        right: desktop && expShown ? panelW : 0,
        top: desktop ? 100 : 120,
        bottom: dockH + (desktop ? 14 : 50),
      }
  const keyResults = scene ? keyIds.map((k) => scene.educational.results.find((q) => q.id === k)!).filter(Boolean).slice(0, 4) : []

  return (
    <div ref={wsRef} className={`ws ${focus ? 'is-focus' : ''} ${tab ? 'has-sheet' : ''} ${formula ? 'has-solution' : ''}`} data-mode={mode} style={{ ['--dock-h' as string]: `${dockH}px` }}>
      {/* the stage: the whole workspace */}
      <div className="ws-stage">
        {!active ? null : scene ? (
          <Stage
            scene={scene}
            ghost={ghost}
            clock={clock}
            view={view}
            mode={mode}
            camera={camera}
            cameraDriving={driving}
            onUserCamera={onUserCamera}
            quality={quality}
            onQuality={setQuality}
            inset={inset}
          />
        ) : (
          <div className="ws-loading" aria-live="polite">
            <span className="orb" />
            {error ?? 'Preparing the lab…'}
          </div>
        )}
        {explaining === family && active && explainer && (
          <Suspense fallback={null}>
            <Explainer inline startId={explainer.id} onClose={() => setExplaining(null)} onTry={() => setExplaining(null)} />
          </Suspense>
        )}
      </div>

      {/* top bar: identity, where you are, the question */}
      <header className="topbar">
        <div className="brand">
          <button type="button" className="brand-home" aria-label="RealSim home" title="Home" onClick={onHome}>
            <span className="brand-mark" aria-hidden />
            <span className="brand-name">
              Real<b>Sim</b>
            </span>
          </button>
          <span className="crumbs">
            {formula ? (
              <>
                Physics <i>/</i> {formula.answer.topic.branch_title} <i>/</i> <em>{formula.answer.topic.chapter_title}</em>
              </>
            ) : (
              <>
                Physics <i>/</i> Mechanics <i>/</i> <em>{fam?.title ?? '…'}</em>
              </>
            )}
          </span>
          {explainer && active && !formula && (
            <button type="button" className="ws-explain" onClick={() => setExplaining(family)} disabled={explaining === family} title={explainer.title}>
              <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden>
                <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
              </svg>
              Explain it
            </button>
          )}
        </div>
        <form
          className="qbar"
          onSubmit={(e) => {
            e.preventDefault()
            void read()
          }}
        >
          <Spark size={16} className="qbar-icon" />
          <input
            aria-label="Ask a physics question or type a problem"
            placeholder="Ask a question or type a problem, e.g. Why doesn't a heavier object fall faster?"
            value={problem}
            onChange={(e) => setProblem(e.target.value)}
          />
          <button type="button" className="qbar-examples" aria-expanded={menu === 'examples'} onClick={() => setMenu(menu === 'examples' ? null : 'examples')}>
            Examples
          </button>
          <button type="submit" className="btn-primary" disabled={reading || !!llmStatus || !problem.trim()} title={llmStatus ?? undefined}>
            {reading ? 'Reading…' : 'Explore'}
          </button>
          {menu === 'examples' && (
            <div className="menu examples-menu" role="menu">
              {families.map((f) => (
                <div key={f.name}>
                  <span className="eyebrow">{f.title}</span>
                  {f.examples.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProblem(ex)
                        setMenu(null)
                      }}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </form>
        <div className="top-actions">
          <button type="button" className="icon-btn" aria-label="Physics curriculum" title="Explore the physics curriculum" onClick={() => onExplore()}>
            <Grid />
          </button>
          <button type="button" className="icon-btn" aria-label="Display settings" aria-expanded={menu === 'display'} title="Display" onClick={() => setMenu(menu === 'display' ? null : 'display')}>
            <Settings />
          </button>
          <button type="button" className="icon-btn" aria-label="Compare with a real video" title="Check a projectile against a real video" onClick={onVideo}>
            <Video />
          </button>
          <button type="button" className={`icon-btn ${focus ? 'on' : ''}`} aria-label="Focus mode" aria-pressed={focus} title="Focus mode (F, Esc to leave)" onClick={() => setFocus((f) => !f)}>
            <Focus />
          </button>
          {menu === 'display' && (
            <div className="menu display-menu" role="dialog" aria-label="Display settings">
              <span className="eyebrow">Look</span>
              <div className="look-grid">
                {Object.values(MODES).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={mode === m.id ? 'on' : undefined}
                    aria-pressed={mode === m.id}
                    onClick={() => {
                      setMode(m.id as VisualMode)
                      setView((v) => ({ ...v, scanAt: performance.now() }))
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <span className="eyebrow">Rendering quality</span>
              <div className="look-grid three">
                {(['high', 'medium', 'low'] as QualityTier[]).map((q) => (
                  <button key={q} type="button" className={quality === q ? 'on' : undefined} aria-pressed={quality === q} onClick={() => setQuality(q)}>
                    {q[0].toUpperCase() + q.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </header>

      {(readNote || error || llmStatus) && (
        <div className="toasts" aria-live="polite">
          {llmStatus && <p className="toast warn">{llmStatus} You can still use the experiment controls.</p>}
          {readNote && (
            <p className="toast">
              {readNote}
              <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setReadNote(null)}>
                <Close size={14} />
              </button>
            </p>
          )}
          {error && scene && <p className="toast bad">{error}</p>}
        </div>
      )}

      {formula && (
        <SolutionView
          key={formula.question}
          answer={formula.answer}
          question={formula.question}
          onClose={() => setFormula(null)}
          onOpenTopic={(id) => onExplore(id)}
        />
      )}

      {scene && (
        <>
          {/* the scene's title and outcome, over the stage */}
          <div className="scene-title">
            <h1>{scene.title}</h1>
            <span className={`regime ${scene.educational.regime.name === 'static hold' ? 'hold' : ''}`}>{scene.educational.regime.name}</span>
          </div>

          <FloatPanel
            side="left"
            title={TUTOR.name}
            icon={<span className="tutor-avatar" aria-hidden />}
            open={tutorOpen}
            onToggle={() => openTutor(!tutorOpen)}
            className="tutor-panel"
            actions={<span className="panel-sub">AI tutor</span>}
          >
            <LessonPlayer
              ref={lesson}
              scene={scene}
              family={family}
              params={solvedParams.current ?? params ?? {}}
              clock={clock}
              setView={setView}
              setCamera={setCamera}
              llmStatus={llmStatus}
              currentStep={currentStep}
              intro={understood && <Understood analysis={understood.analysis} plan={understood.plan} />}
            />
          </FloatPanel>

          <FloatPanel side="right" title="Experiment" icon={<Sliders size={16} />} open={expShown} onToggle={() => openExp(!expShown)} className="exp-panel">
            <div className="exp-results" aria-label="Key results">
              {keyResults.map((q) => (
                <div key={q.id} className={`kr ${view.answer === q.id ? 'lit' : ''}`} title={q.name}>
                  <span className="kr-name">{q.name}</span>
                  <span className="kr-val" key={String(q.value)}>
                    {q.value === null ? '–' : Number(q.value.toPrecision(3))}
                    <small>{q.unit}</small>
                  </span>
                </div>
              ))}
            </div>
            {fam && params && (
              <ExperimentPanel
                fam={fam}
                params={params}
                setParams={(u) => setParams((p) => (p ? u(p) : p))}
                card={ghost ? card : null}
                onClearGhost={() => {
                  setGhost(null)
                  setCard(null)
                }}
              />
            )}
            <button type="button" className={`checks-chip ${checksOk ? 'ok' : 'bad'}`} onClick={() => setTab('validation')}>
              {checksOk ? `✓ ${scene.checks.length} physics checks passed` : '⚠ A physics check failed'}
            </button>
          </FloatPanel>

          {!driving && (
            <button type="button" className="give-camera" onClick={() => setDriving(true)}>
              <Camera size={16} /> Let {TUTOR.name} move the camera
            </button>
          )}

          {tab && (
            <InfoSheet
              scene={scene}
              tab={tab}
              onClose={() => setTab(null)}
              lit={view.answer}
              litStep={view.equations.at(-1) ?? null}
              now={now}
              onSeek={(t) => clock.seek(t)}
              keyIds={keyIds}
            />
          )}

          <Dock clock={clock} now={now} end={scene.timeline?.t_end ?? 0} mode={view.mode} onMode={goMode} tabs={tabs} tab={tab} onTab={setTab} />

          <div className="mobile-toggles">
            <button type="button" className={tutorOpen ? 'on' : undefined} aria-pressed={tutorOpen} onClick={() => openTutor(!tutorOpen)}>
              {TUTOR.name}
            </button>
            <button type="button" className={expShown ? 'on' : undefined} aria-pressed={expShown} onClick={() => openExp(!expShown)}>
              Experiment
            </button>
          </div>

          {focus && (
            <button type="button" className="focus-exit" onClick={() => setFocus(false)}>
              Exit focus <kbd>Esc</kbd>
            </button>
          )}
        </>
      )}
    </div>
  )
}

/** What the reader understood, and the plan code chose for it. */
function Understood({ analysis, plan }: { analysis: QuestionAnalysis; plan: LearningPlan }) {
  return (
    <div className="understood">
      <span className="eyebrow">What I understood</span>
      <div className="tags">
        <span>{analysis.topic}</span>
        <span>{analysis.question_type === 'conceptual' ? 'a “why” question' : 'a problem to solve'}</span>
      </div>
      {analysis.belief && (
        <p>
          It tests the idea that <em>“{analysis.belief}”</em>.
        </p>
      )}
      <ol className="plan">
        {plan.stages.map((s) => (
          <li key={s.id} title={s.detail}>
            {s.title}
          </li>
        ))}
      </ol>
    </div>
  )
}

function labelOf(families: FamilyInfo[], family: string, id: string) {
  return families.find((f) => f.name === family)?.fields.find((x) => x.id === id)?.label ?? id
}
