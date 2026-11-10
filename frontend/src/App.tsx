import { useEffect, useState } from 'react'
import { getHealth } from './api'
import Lab from './components/Lab'
import VideoLab from './components/VideoLab'
import './App.css'

export default function App() {
  const [llmStatus, setLlmStatus] = useState<string | null>('Checking backend…')
  const [video, setVideo] = useState(false)

  useEffect(() => {
    getHealth()
      .then((h) => setLlmStatus(h.llm_configured ? null : (h.llm_detail ?? 'Problem reader offline.')))
      .catch((e: Error) => setLlmStatus(e.message))
  }, [])

  return (
    <div className="app">
      <header>
        <h1>
          Real<span>Sim</span>
        </h1>
        <p>Where textbook physics meets the real world.</p>
      </header>

      <Lab llmStatus={llmStatus} />

      <details className="video-section" onToggle={(e) => setVideo((e.target as HTMLDetailsElement).open)}>
        <summary>Check a projectile against a real video (optional)</summary>
        <p className="small muted">
          Predict a ball leaving a table, then track a real throw in a video and compare, with honest uncertainties.
        </p>
        {video && <VideoLab llmStatus={llmStatus} />}
      </details>

      <footer className="muted small">
        Every force, motion and number comes from RealSim's deterministic physics engine. The AI only reads the problem and
        chooses how to explain it; it can't change the physics.
      </footer>
    </div>
  )
}
