import { useEffect, useRef, useState } from 'react'
import { getHealth } from './api'
import Lab, { type LabHandle } from './components/Lab'
import { EngineLab } from './platform/EngineLab'
import { Explorer } from './platform/Explorer'
import { Close } from './components/ui/icons'
import VideoLab from './components/VideoLab'
import './App.css'

export default function App() {
  const [llmStatus, setLlmStatus] = useState<string | null>('Checking backend…')
  const [video, setVideo] = useState(false)
  const [explore, setExplore] = useState<{ section: string | null } | null>(null)
  const lab = useRef<LabHandle>(null)
  const [engine, setEngine] = useState<string | null>(null)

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

  return (
    <div className="app">
      <Lab ref={lab} llmStatus={llmStatus} onVideo={() => setVideo(true)} onExplore={(section) => setExplore({ section: section ?? null })} />

      {explore && (
        <Explorer
          initialSection={explore.section}
          onClose={() => setExplore(null)}
          onAsk={(text) => {
            setExplore(null)
            lab.current?.ask(text)
          }}
          onOpenFamily={(family) => {
            setExplore(null)
            if (family === 'video') setVideo(true)
            else if (family.startsWith('engine:')) setEngine(family.slice(7))
            else lab.current?.openFamily(family)
          }}
        />
      )}

      {engine && <EngineLab key={engine} name={engine} onClose={() => setEngine(null)} onPick={setEngine} />}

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
