// An interactive lab for one specialized engine (optics, circuits, fields, pendulum, waves, orbits,
// gas). Every control change re-runs the engine on the backend (debounced, cancellable); the page
// shows the engine's figure (as a 3D lab, or as the exact 2D diagram), its readouts and its own validation checks.

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { getEngines, runEngine } from '../api'
import { ParamSlider } from '../components/ui/controls'
import { fmtNum } from '../components/ui/format'
import { Close, Pause, Play } from '../components/ui/icons'
import { Figure3D } from './Figure3D'
import { FigureView, GraphView } from './FigureView'
import type { EngineInfo, Figure } from './figure'
import { shortForEngine } from '../shorts/catalog'
import { LiveScene, liveDefFor } from '../shorts/liveScene'
import './EngineLab.css'

// the narrated, cut-open explanation, played inside the lab's own view
const Explainer = lazy(() => import('../shorts/ShortPlayer'))

type Params = Record<string, number | string>

function Value({ v }: { v: number | null }) {
  if (v === null) return <>–</>
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const [m, e] = v.toExponential(3).split('e')
    return (
      <>
        {Number(m)} × 10<sup>{Number(e)}</sup>
      </>
    )
  }
  return <>{fmtNum(v, 4)}</>
}

/** The lab's 3D view: the experiment's explainer scene, run live by the engine; the engine's own figure when there isn't one. */
function Scene3D({ name, figure, params, playing, paused }: { name: string; figure: Figure; params: Params; playing: boolean; paused: boolean }) {
  const def = liveDefFor(name, params)
  const results = useMemo(() => Object.fromEntries(figure.readouts.map((r) => [r.id, r.value])), [figure])
  if (def) return <LiveScene def={def} results={results} params={params} paused={paused} />
  return <Figure3D figure={figure} playing={playing} paused={paused} />
}

export function EngineLab({ name, onClose, onPick, initial, source }: { name: string; onClose: () => void; onPick: (name: string) => void; initial?: Params; source?: string }) {
  const short = shortForEngine(name)
  const [explaining, setExplaining] = useState(false)
  // concepts first: the engine's numbers stay in a drawer until the student asks for them
  const [showNumbers, setShowNumbers] = useState(false)
  const [engines, setEngines] = useState<EngineInfo[]>([])
  const [changes, setChanges] = useState<Params>(initial ?? {}) // the student's changes on top of the engine's defaults
  const [figure, setFigure] = useState<Figure | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(true)
  const [busy, setBusy] = useState(false)
  const [view3d, setView3d] = useState(true)
  const version = useRef(0)
  const engine = engines.find((e) => e.name === name)

  useEffect(() => {
    getEngines()
      .then(setEngines)
      .catch((e: Error) => setError(e.message))
  }, [])
  // (the page is remounted for each engine, so `changes` starts empty)
  const params = useMemo<Params | null>(() => (engine ? { ...engine.defaults, ...changes } : null), [engine, changes])
  // re-run on every change: debounced, cancellable, and a late answer never replaces a newer one
  useEffect(() => {
    if (!params || !engine) return
    const ctrl = new AbortController()
    const v = ++version.current
    const timer = setTimeout(() => {
      setBusy(true)
      runEngine(engine.name, params, ctrl.signal)
        .then((f) => {
          if (v !== version.current) return
          setFigure(f)
          setError(null)
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError' && v === version.current) setError(e.message)
        })
        .finally(() => v === version.current && setBusy(false))
    }, 120)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [params, engine])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const set = (id: string, value: number | string) => setChanges((c) => ({ ...c, [id]: value }))
  const checksOk = figure ? figure.checks.every((c) => c.ok) : true
  return (
    <div className={`elab cinematic ${showNumbers ? 'numbers-open' : ''}`} role="dialog" aria-label={engine ? `${engine.title} lab` : 'Simulation lab'}>
      <header className="elab-top">
        <span className="brand-mark" aria-hidden />
        <nav className="elab-nav" aria-label="Simulations">
          {engines.map((e) => (
            <button key={e.name} type="button" className={e.name === name ? 'on' : undefined} aria-pressed={e.name === name} onClick={() => onPick(e.name)}>
              {e.title}
            </button>
          ))}
        </nav>
        {short && (
          <button type="button" className="elab-watch" onClick={() => setExplaining(true)} disabled={!figure || explaining} title={short.title}>
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
            Explain it
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Close the lab" title="Close (Esc)" onClick={onClose}>
          <Close />
        </button>
      </header>

      <div className="elab-main">
        <aside className="elab-side elab-controls" aria-label="Controls">
          {engine && params && (
            <>
              <p className="elab-desc">{engine.description}</p>
              {Object.entries(engine.choices).map(([id, options]) => {
                const heading = engine.choice_labels?.[id]
                // a long list (the ten worlds) is a menu; a short one is a row of buttons
                if (options.length > 6)
                  return (
                    <label key={id} className="elab-select">
                      <span>{heading ?? id.replaceAll('_', ' ')}</span>
                      <select value={String(params[id])} onChange={(e) => set(id, e.target.value)}>
                        {options.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )
                return (
                  <div key={id} className="elab-choice" role="radiogroup" aria-label={heading ?? id.replaceAll('_', ' ')}>
                    {options.map(([value, label]) => (
                      <button key={value} type="button" role="radio" aria-checked={params[id] === value} className={params[id] === value ? 'on' : undefined} onClick={() => set(id, value)}>
                        {label}
                      </button>
                    ))}
                  </div>
                )
              })}
              {engine.sliders.map((s) => (
                <ParamSlider key={s.id} id={`${engine.name}-${s.id}`} label={s.label} unit={s.unit} min={s.min} max={s.max} step={s.step} value={Number(params[s.id])} onChange={(v) => set(s.id, v)} />
              ))}
              {engine.presets.length > 0 && (
                <div className="elab-presets">
                  <span className="eyebrow">Try</span>
                  {engine.presets.map((p) => (
                    <button key={p.label} type="button" onClick={() => setChanges(p.params)}>
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="link" onClick={() => setChanges({})}>
                Reset to the defaults
              </button>
            </>
          )}
        </aside>

        <main className="elab-stage">
          {figure ? (
            <>
              <div className="elab-title">
                {source && <span className="elab-source">{source}</span>}
                <h1>{figure.title}</h1>
                <p>{figure.caption}</p>
              </div>
              <div className={`elab-figure ${busy ? 'busy' : ''}`}>
                {view3d ? <Scene3D name={name} figure={figure} params={params ?? {}} playing={playing} paused={explaining} /> : <FigureView figure={figure} playing={playing} />}
                {explaining && short && (
                  <Suspense fallback={null}>
                    <Explainer inline startId={short.id} onClose={() => setExplaining(false)} onTry={() => setExplaining(false)} />
                  </Suspense>
                )}
                <button type="button" className="elab-numbers-toggle" aria-pressed={showNumbers} onClick={() => setShowNumbers((s) => !s)}>
                  {showNumbers ? 'Hide the numbers' : 'The numbers'}
                </button>
                <div className="elab-view" role="radiogroup" aria-label="View">
                  <button type="button" role="radio" aria-checked={view3d} className={view3d ? 'on' : undefined} onClick={() => setView3d(true)}>
                    3D lab
                  </button>
                  <button type="button" role="radio" aria-checked={!view3d} className={!view3d ? 'on' : undefined} onClick={() => setView3d(false)}>
                    Diagram
                  </button>
                </div>
                {figure.animation && (
                  <button type="button" className="icon-btn elab-play" aria-label={playing ? 'Pause the animation' : 'Play the animation'} onClick={() => setPlaying((p) => !p)}>
                    {playing ? <Pause /> : <Play />}
                  </button>
                )}
              </div>
              {figure.graphs.length > 0 && (
                <div className="elab-graphs">
                  {figure.graphs.map((g) => (
                    <GraphView key={g.title} graph={g} />
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="ws-loading">
              <span className="orb" />
              {error ?? 'Running the engine…'}
            </div>
          )}
          {error && figure && <p className="error elab-error">{error}</p>}
        </main>

        <aside className="elab-side elab-readouts" aria-label="Measurements">
          {figure && (
            <>
              <span className="eyebrow">Results from the engine</span>
              <dl className="elab-values">
                {figure.readouts
                  .filter((r) => r.source === 'result')
                  .map((r) => (
                    <div key={r.id}>
                      <dt>{r.label}</dt>
                      <dd>
                        <Value v={r.value} /> <small>{r.value === null ? '' : r.unit}</small>
                        {r.note && <span className="note">{r.note}</span>}
                      </dd>
                    </div>
                  ))}
              </dl>
              <span className="eyebrow">Your inputs</span>
              <dl className="elab-values inputs">
                {figure.readouts
                  .filter((r) => r.source === 'input' && r.value !== null)
                  .map((r) => (
                    <div key={r.id}>
                      <dt>{r.label}</dt>
                      <dd>
                        <Value v={r.value} /> <small>{r.unit}</small>
                      </dd>
                    </div>
                  ))}
              </dl>
              <span className="eyebrow">The engine checks itself</span>
              <ul className={`elab-checks ${checksOk ? 'ok' : 'bad'}`}>
                {figure.checks.map((c) => (
                  <li key={c.name} className={c.ok ? 'ok' : 'bad'} title={`error ${c.value.toExponential(1)}, allowed ${c.tolerance.toExponential(0)}${c.detail ? ` · ${c.detail}` : ''}`}>
                    {c.ok ? '✓' : '✗'} {c.name}
                  </li>
                ))}
              </ul>
              <span className="eyebrow">The model</span>
              <ul className="elab-notes">
                {figure.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
