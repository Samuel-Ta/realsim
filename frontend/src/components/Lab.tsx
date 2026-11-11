import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, getFamilies, readProblem, solveFamily } from '../api'
import type { ComparisonCard, FamilyInfo, LearningPlan, QuestionAnalysis, SceneGraph } from '../scene/SceneGraph'
import { createClock } from '../three/clock'
import { Stage } from '../three/Stage'
import { INITIAL_VIEW, type CameraCommand, type ViewState } from '../three/view'
import { deepFreeze, ENCODINGS } from '../three/truth/visualTruth'
import { MODES, type QualityTier, type VisualMode } from '../three/visualConfig'
import { LessonPlayer, type LessonHandle } from './LessonPlayer'
import { LiveGraph } from './LiveGraph'
import './Lab.css'

type Params = Record<string, number | string>

const fmt = (v: number | null, unit = '') => {
  if (v === null) return '–'
  const a = Math.abs(v)
  const s = a === 0 ? '0' : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toPrecision(3)
  return unit ? `${s} ${unit}` : s
}

export default function Lab({ llmStatus }: { llmStatus: string | null }) {
  const [families, setFamilies] = useState<FamilyInfo[]>([])
  const [family, setFamily] = useState('incline')
  const [params, setParams] = useState<Params | null>(null)
  const [scene, setScene] = useState<SceneGraph | null>(null)
  const [ghost, setGhost] = useState<SceneGraph | null>(null)
  const [card, setCard] = useState<ComparisonCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState<string | null>(null)
  const [understood, setUnderstood] = useState<{ analysis: QuestionAnalysis; plan: LearningPlan } | null>(null)
  const [view, setView] = useState<ViewState>(INITIAL_VIEW)
  const [camera, setCamera] = useState<CameraCommand | null>(null)
  const [driving, setDriving] = useState(true)
  const [quality, setQuality] = useState<QualityTier>('high')
  const [mode, setMode] = useState<VisualMode>('physical')
  const [showKey, setShowKey] = useState(false)
  const [now, setNow] = useState(0)
  const clock = useMemo(() => createClock(), [])
  const version = useRef(0)
  const solvedParams = useRef<Params | null>(null)
  const lesson = useRef<LessonHandle>(null)
  const sceneRef = useRef<SceneGraph | null>(null)
  sceneRef.current = scene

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

  const onUserCamera = useCallback(() => setDriving(false), [])

  const read = async () => {
    if (!problem.trim()) return
    setReading(true)
    setReadNote(null)
    setError(null)
    try {
      const r = await readProblem(problem)
      if (!r.supported) {
        setReadNote(`RealSim can't solve that kind of problem yet: ${r.reason}`)
        return
      }
      lesson.current?.stop()
      setUnderstood(r.analysis && r.plan ? { analysis: r.analysis, plan: r.plan } : null)
      solvedParams.current = null // a new problem: no ghost
      setGhost(null)
      setCard(null)
      setFamily(r.family!)
      setParams(r.params!)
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
  const results = scene ? new Map(scene.educational.results.map((q) => [q.id, q])) : new Map()
  const quantities = scene ? new Map([...scene.educational.inputs, ...scene.educational.results].map((q) => [q.id, q])) : new Map()
  // the answers to show first: the results the solver marks as key (older scenes: a fixed list)
  const keyed = scene?.educational.results.filter((q) => q.key).map((q) => q.id) ?? []
  const keyResults = keyed.length ? keyed : ['a0', 'f_holds', 'f_rolls', 'f_slides_down', 'N', 't_bottom', 'v_bottom', 't_stop', 'd_stop', 'angle_crit'].filter((k) => results.has(k))
  const checksOk = scene ? scene.checks.every((c) => c.ok) : true

  return (
    <section className="lab" aria-label="3D physics lab">
      <div className="lab-problem">
        <textarea
          aria-label="Type a statics or dynamics problem"
          placeholder="Type a problem, e.g. A 5 kg block rests on a 30° incline with μs = 0.4 and μk = 0.3. Does it slide?"
          value={problem}
          onChange={(e) => setProblem(e.target.value)}
          rows={2}
        />
        <div className="lab-problem-actions">
          <button type="button" className="primary" onClick={read} disabled={reading || !!llmStatus || !problem.trim()} title={llmStatus ?? undefined}>
            {reading ? 'Reading…' : 'Solve it in 3D'}
          </button>
          {families.flatMap((f) =>
            f.examples.slice(0, 2).map((ex, i) => (
              <button key={`${f.name}-${i}`} type="button" className="chip" title={ex} onClick={() => setProblem(ex)}>
                {f.title} {i + 1}
              </button>
            )),
          )}
        </div>
        {llmStatus && <p className="small muted">{llmStatus} You can still use the sliders below.</p>}
        {readNote && <p className="small note">{readNote}</p>}
        {error && <p className="error small">{error}</p>}
      </div>

      {scene && (
        <div className="lab-main">
          <div className="lab-stage-col">
            <div className="lab-stage-head">
              <h2>{scene.title}</h2>
              <span className={`regime-pill ${scene.educational.regime.name === 'static hold' ? 'hold' : 'move'}`}>{scene.educational.regime.name}</span>
            </div>
            <div className="lab-stage-wrap">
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
              />
              {!driving && (
                <button type="button" className="give-camera" onClick={() => setDriving(true)}>
                  🎥 Let Buddy move the camera
                </button>
              )}
            </div>
            <Playback clock={clock} now={now} end={scene.timeline?.t_end ?? 0} />
            {scene.educational.graphs.map((g) => (
              <LiveGraph key={g.id} graph={g} now={now} quantities={quantities} onSeek={(t) => clock.seek(t)} />
            ))}
            <div className="lab-modes">
              <label htmlFor="mode">View</label>
              <input
                id="mode"
                type="range"
                min={0}
                max={2}
                step={0.01}
                value={view.mode}
                onChange={(e) => setView((v) => ({ ...v, mode: Number(e.target.value), allForces: true, scanAt: performance.now() }))}
              />
              <div className="mode-names" aria-hidden>
                <span>Physical</span>
                <span>Diagram</span>
                <span>Analytical</span>
              </div>
              <label className="small visual-mode">
                Look{' '}
                <select
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value as VisualMode)
                    setView((v) => ({ ...v, scanAt: performance.now() }))
                  }}
                >
                  {Object.values(MODES).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="small key-button" onClick={() => setShowKey((k) => !k)} aria-expanded={showKey}>
                ⓘ What am I seeing?
              </button>
              <label className="small quality">
                Quality{' '}
                <select value={quality} onChange={(e) => setQuality(e.target.value as QualityTier)}>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>
            </div>
            {showKey && (
              <div className="visual-key" role="region" aria-label="What each visual means">
                <p className="small muted">Every visual element, and where it comes from. Glow and motion only point your eye; numbers come from the physics engine.</p>
                <table className="small">
                  <tbody>
                    {ENCODINGS.map((e) => (
                      <tr key={e.element}>
                        <td>
                          <b>{e.element}</b>
                        </td>
                        <td>
                          <span className={`src src-${e.sourceType}`}>{e.sourceType === 'physical_result' ? 'physics' : e.sourceType === 'input' ? 'your input' : 'visual'}</span>
                        </td>
                        <td>{e.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <LessonPlayer
              ref={lesson}
              scene={scene}
              family={family}
              params={solvedParams.current ?? params ?? {}}
              clock={clock}
              setView={setView}
              setCamera={setCamera}
              llmStatus={llmStatus}
            />
          </div>

          <aside className="lab-side">
            {understood && (
              <div className="understood-card" role="region" aria-label="What RealSim understood">
                <h3>What RealSim understood</h3>
                <p className="small">
                  <span className="tag">{understood.analysis.subject}</span> <span className="tag">{understood.analysis.topic}</span>{' '}
                  <span className="tag">{understood.analysis.question_type === 'conceptual' ? 'a “why” question' : 'a problem to solve'}</span>
                </p>
                {understood.analysis.belief && (
                  <p className="small">
                    It tests the idea that <em>“{understood.analysis.belief}”</em>.
                  </p>
                )}
                <p className="small muted">How we'll work through it ({understood.plan.strategy}):</p>
                <ol className="plan small">
                  {understood.plan.stages.map((st) => (
                    <li key={st.id}>
                      <b>{st.title}</b>: {st.detail}
                    </li>
                  ))}
                </ol>
                {understood.analysis.assumptions.length > 0 && (
                  <details className="small">
                    <summary>Assumptions in the model</summary>
                    <ul>
                      {understood.analysis.assumptions.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
            <div className="regime-card">
              <h3>What happens</h3>
              <p>
                <strong>{scene.educational.regime.name}</strong>: {scene.educational.regime.reason}.
              </p>
              {scene.educational.regime.threshold && <p className="small muted">It {scene.educational.regime.threshold}.</p>}
              <dl className="answers">
                {keyResults.map((k) => {
                  const q = results.get(k)!
                  return (
                    <div key={k} className={view.answer === k ? 'lit' : undefined}>
                      <dt>{q.name}</dt>
                      <dd>
                        {q.symbol} = {fmt(q.value, q.unit)}
                      </dd>
                    </div>
                  )
                })}
              </dl>
              <p className={`small checks ${checksOk ? 'ok' : 'bad'}`} title={scene.checks.map((c) => `${c.name}: ${c.value.toExponential(1)}`).join('\n')}>
                {checksOk ? `✓ Physics checks passed (${scene.checks.map((c) => c.name).join(', ')})` : '⚠ A physics check failed: please report this problem.'}
              </p>
            </div>

            {card && ghost && (
              <div className="ghost-card">
                <h3>
                  What changed <button type="button" className="link" onClick={() => { setGhost(null); setCard(null) }}>clear ghost</button>
                </h3>
                {card.inputs.map((i) => (
                  <p key={i.id} className="small">
                    {i.symbol}: {fmt(i.from, i.unit)} → <strong>{fmt(i.to, i.unit)}</strong>
                  </p>
                ))}
                {card.regime.from !== card.regime.to && (
                  <p className="regime-change">
                    {card.regime.from} → <strong>{card.regime.to}</strong>
                  </p>
                )}
                <table className="small">
                  <tbody>
                    {card.values.map((v) => (
                      <tr key={v.id}>
                        <td>{v.name}</td>
                        <td className="ghost-old">{fmt(v.from, v.unit)}</td>
                        <td>→ {fmt(v.to, v.unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="small">{card.reason}</p>
                <p className="small muted">The amber ghost is the previous run, on the same clock.</p>
              </div>
            )}

            {fam && params && (
              <div className="sliders">
                <h3>Change it</h3>
                {fam.fields.map((f) =>
                  f.choices.length ? (
                    <div key={f.id} className="choice" role="group" aria-label={f.label}>
                      {f.choices.map(([val, lab]) => (
                        <button key={val} type="button" className={params[f.id] === val ? 'on' : undefined} onClick={() => setParams((p) => ({ ...p!, [f.id]: val }))}>
                          {lab}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <label key={f.id} className="slider">
                      <span>
                        {f.label} <b>{fmt(Number(params[f.id]), f.unit)}</b>
                      </span>
                      <input
                        type="range"
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        value={Number(params[f.id])}
                        aria-label={f.label}
                        onChange={(e) => {
                          const val = Number(e.target.value)
                          setParams((p) => {
                            const next = { ...p!, [f.id]: val }
                            // keep μk ≤ μs while dragging either
                            if (f.id === 'mu_s' && Number(next.mu_k) > val) next.mu_k = val
                            if (f.id === 'mu_k' && Number(next.mu_s) < val) next.mu_s = val
                            return next
                          })
                        }}
                      />
                    </label>
                  ),
                )}
              </div>
            )}

            <div className="steps">
              <h3>Worked solution</h3>
              <ol className="steps-scroll">
                {scene.educational.steps.map((s) => (
                  <li key={s.id} data-step={s.id} className={view.equations.at(-1) === s.id ? 'lit' : undefined}>
                    <strong>{s.title}</strong>
                    <p className="small">{s.text}</p>
                    {s.equation && <code>{s.equation}</code>}
                    {s.substituted && <code className="sub">{s.substituted}</code>}
                  </li>
                ))}
              </ol>
            </div>
          </aside>
        </div>
      )}
    </section>
  )
}

function labelOf(families: FamilyInfo[], family: string, id: string) {
  return families.find((f) => f.name === family)?.fields.find((x) => x.id === id)?.label ?? id
}

function Playback({ clock, now, end }: { clock: ReturnType<typeof createClock>; now: number; end: number }) {
  const [, force] = useState(0)
  useEffect(() => clock.subscribe(() => force((n) => n + 1)), [clock])
  if (end <= 0) return <p className="small muted playback-static">Nothing moves: this is a statics problem.</p>
  return (
    <div className="playback" role="group" aria-label="Playback">
      <button type="button" onClick={() => clock.seek(0)} aria-label="Back to the start">
        ⏮
      </button>
      <button type="button" onClick={() => clock.step(-1 / 60)} aria-label="Step back">
        ◂
      </button>
      <button type="button" className="primary" onClick={() => (clock.playing ? clock.pause() : clock.play())} aria-label={clock.playing ? 'Pause' : 'Play'}>
        {clock.playing ? '⏸' : '▶'}
      </button>
      <button type="button" onClick={() => clock.step(1 / 60)} aria-label="Step forward">
        ▸
      </button>
      <button type="button" className={clock.direction < 0 ? 'on' : undefined} onClick={() => clock.reverse()} aria-label="Play in reverse">
        ⇄
      </button>
      <input type="range" min={0} max={end} step={0.001} value={now} aria-label="Time" onChange={(e) => clock.seek(Number(e.target.value))} />
      <span className="t">
        {now.toFixed(2)} / {end.toFixed(2)} s
      </span>
      <select value={clock.speed} onChange={(e) => clock.setSpeed(Number(e.target.value))} aria-label="Speed">
        {[0.25, 0.5, 1, 2].map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
    </div>
  )
}
