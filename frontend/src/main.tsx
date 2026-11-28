import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import 'katex/dist/katex.min.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// ?demo plays the demo video's script in the real app; ?demo=record also records it (see src/demo/autopilot.ts)
const demo = new URLSearchParams(location.search).get('demo')
if (demo !== null) void import('./demo/autopilot').then((m) => m.runDemo(demo === 'record'))
