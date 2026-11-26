import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { getHealth } from './api'
import Lab, { type LabHandle } from './components/Lab'
import { EngineLab } from './platform/EngineLab'
import { Explorer } from './platform/Explorer'
import { Curtain, Grain, type CurtainHandle } from './platform/craft'
import { Home } from './platform/Home'
import { Close } from './components/ui/icons'
import VideoLab from './components/VideoLab'
import './App.css'

const Explainer = lazy(() => import('./shorts/ShortPlayer'))


// The app opens on the homepage. The 3D lab stays mounted underneath (so a question asked on the
// homepage goes straight into it), but its stage only renders once the student goes there.
export default function App() {
  const [llmStatus, setLlmStatus] = useState<string | null>('Checking backend…')
  const [view, setView] = useState<'home' | 'lab'>('home')
  const [video, setVideo] = useState(false)
  const [explore, setExplore] = useState<{ section: string | null; group: string | null } | null>(null)
  const lab = useRef<LabHandle>(null)
  const curtain = useRef<CurtainHandle>(null)
  // from the homepage, labs open behind a curtain transition
  const go = (label: string, then: () => void) => (curtain.current ? curtain.current.play(label, then) : then())
  const [engine, setEngine] = useState<{ name: string; params?: Record<string, number | string>; source?: string } | null>(null)
  // a "why" question for Dr. Toby: answered with an explainer film cut for it
  // or one of his films, opened directly
  const [toby, setToby] = useState<{ q?: string; film?: string; n: number } | null>(null)

  useEffect(() => {
    getHealth()
      .then((h) => setLlmStatus(h.llm_configured ? null : (h.llm_detail ?? 'Problem reader offline.')))
      .catch((e: Error) => setLlmStatus(e.message))
  }, [])

  useEffect(() => {
    if (!video) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setVideo(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [video])

  const ask = (text: string) => {
    setExplore(null)
    setView('lab')
    lab.current?.ask(text)
  }
  // a simulation: 'video', 'engine:<name>', or a 3D family in the lab
  const open = (id: string) => {
    setExplore(null)
    if (id === 'video') setVideo(true)
    else if (id.startsWith('engine:')) {
      // a built film's lab carries its setup: 'engine:worlds?experiment=jump&w1=earth…'
      const [name, query] = id.slice(7).split('?')
      const params: Record<string, number | string> = {}
      if (query) new URLSearchParams(query).forEach((v, k) => (params[k] = v !== '' && !isNaN(Number(v)) ? Number(v) : v))
      setEngine({ name, params: query ? params : undefined })
    }
    else {
      setView('lab')
      lab.current?.openFamily(id)
    }
  }

  return (
    <div className="app">
      <Lab
        ref={lab}
        active={view === 'lab'}
        llmStatus={llmStatus}
        onHome={() => setView('home')}
        onVideo={() => setVideo(true)}
        onExplore={(section) => setExplore({ section: section ?? null, group: null })}
      />

      {view === 'home' && <Home covered={!!(explore || engine || video || toby)} onAskToby={(q) => setToby({ q, n: Date.now() })} onWatch={(film) => setToby({ film, n: Date.now() })} llmStatus={llmStatus} onAsk={(t) => go('Let’s find out.', () => ask(t))} onExplore={(group) => setExplore({ section: null, group: group ?? null })} onOpenSim={(id, label) => go(label ?? 'RealSim', () => open(id))}
          onOpenFigure={(f, label) =>
            go(`Figure ${f.figure}`, () => {
              if (f.lab.startsWith('engine:')) setEngine({ name: f.lab.slice(7), params: f.params, source: label })
              else open(f.lab)
            })
          } onVideo={() => setVideo(true)} />}

      {explore && <Explorer initialSection={explore.section} initialGroup={explore.group} onClose={() => setExplore(null)} onAsk={ask} onOpenFamily={open} />}

      {engine && <EngineLab key={`${engine.name}-${engine.source ?? ''}`} name={engine.name} initial={engine.params} source={engine.source} onClose={() => setEngine(null)} onPick={(n) => setEngine({ name: n })} />}



      {toby && (
        <Suspense fallback={null}>
          <Explainer
            key={toby.n}
            question={toby.q}
            startId={toby.film}
            onClose={() => setToby(null)}
            onTry={(lab) => {
              setToby(null)
              open(lab)
            }}
          />
        </Suspense>
      )}

      <Curtain ref={curtain} />
      <Grain />

      {video && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Check a projectile against a real video">
          <div className="overlay-panel">
            <header className="overlay-head">
              <div>
                <span className="eyebrow">Optional · real experiment</span>
                <h2>Check a projectile against a real video</h2>
                <p className="muted small">Predict a ball leaving a table, then track a real throw in a video and compare, with honest uncertainties.</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => setVideo(false)}>
                <Close />
              </button>
            </header>
            <VideoLab llmStatus={llmStatus} />
          </div>
        </div>
      )}
    </div>
  )
}
