import { useEffect, useState } from 'react'
import { ApiError, getHealth, parseProblem, simulate } from './api'
import ParameterPanel, { type Field, type Provenance, type Values } from './components/ParameterPanel'
import ProblemInput from './components/ProblemInput'
import ResultsCard from './components/ResultsCard'
import TrajectoryPlot from './components/TrajectoryPlot'
import VideoPanel from './components/VideoPanel'
import type { MeasureResponse, ParsedProblem, SimulateResponse } from './types'
import './App.css'

const DEFAULTS: Values = { h: '0.80', v0: '1.5', g: '9.81' }
const DEFAULT_PROVENANCE: Record<Field, Provenance> = { h: 'default', v0: 'default', g: 'default' }

// Light client-side checks for instant feedback; the backend validates again.
function validate(values: Values): { nums: Record<Field, number> | null; errors: Partial<Record<Field, string>> } {
  const errors: Partial<Record<Field, string>> = {}
  const nums = { h: Number(values.h), v0: Number(values.v0), g: Number(values.g) }
  if (values.h === '' || !(nums.h > 0)) errors.h = 'must be > 0'
  if (values.v0 === '' || !(nums.v0 >= 0)) errors.v0 = 'must be ≥ 0'
  if (values.g === '' || !(nums.g > 0)) errors.g = 'must be > 0'
  return { nums: Object.keys(errors).length ? null : nums, errors }
}

const round = (v: number) => String(Number(v.toPrecision(4)))

export default function App() {
  const [values, setValues] = useState<Values>(DEFAULTS)
  const [provenance, setProvenance] = useState(DEFAULT_PROVENANCE)
  const [parsed, setParsed] = useState<ParsedProblem | null>(null)
  const [parseBusy, setParseBusy] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const [llmStatus, setLlmStatus] = useState<string | null>('Checking backend…')
  const [sim, setSim] = useState<SimulateResponse | null>(null)
  const [simError, setSimError] = useState<string | null>(null)
  const [measured, setMeasured] = useState<MeasureResponse | null>(null)

  useEffect(() => {
    getHealth()
      .then((h) => setLlmStatus(h.llm_configured ? null : (h.llm_detail ?? 'Problem reader offline. Enter values by hand.')))
      .catch((e: Error) => setLlmStatus(e.message))
  }, [])

  const { nums, errors } = validate(values)

  // Re-simulate whenever the parameters change, debounced so typing stays smooth.
  useEffect(() => {
    const { nums } = validate(values)
    if (!nums) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      simulate({ table_height_m: nums.h, launch_speed_m_s: nums.v0, g_m_s2: nums.g }, ctrl.signal)
        .then((s) => {
          setSim(s)
          setSimError(null)
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setSimError(e.message)
        })
    }, 150)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [values])

  const onChange = (field: Field, value: string) => {
    setValues((v) => ({ ...v, [field]: value }))
    setProvenance((p) => ({ ...p, [field]: 'edited' }))
  }

  const onParse = async (text: string) => {
    setParseBusy(true)
    setParseError(null)
    try {
      const p = await parseProblem(text)
      setParsed(p)
      setValues((v) => ({
        h: p.table_height_m !== null ? round(p.table_height_m) : v.h,
        v0: p.launch_speed_m_s !== null ? round(p.launch_speed_m_s) : v.v0,
        g: round(p.g_m_s2),
      }))
      setProvenance({
        h: p.table_height_m !== null ? 'problem' : 'missing',
        v0: p.launch_speed_source === 'given' ? 'problem' : p.launch_speed_source === 'missing' ? 'missing' : 'ramp',
        g: p.g_assumed ? 'assumed' : 'problem',
      })
    } catch (e) {
      setParseError(e instanceof ApiError || e instanceof Error ? e.message : String(e))
    } finally {
      setParseBusy(false)
    }
  }

  return (
    <div className="app">
      <header>
        <h1>
          Real<span>Sim</span>
        </h1>
        <p>Where textbook physics meets the real world.</p>
      </header>

      <main>
        <div className="col">
          <ProblemInput onSubmit={onParse} busy={parseBusy} disabledReason={llmStatus} />
          {parseError && <p className="error banner">{parseError}</p>}
          <ParameterPanel values={values} provenance={provenance} errors={errors} parsed={parsed} onChange={onChange} />
        </div>
        <div className="col">
          <section className="card plot-card">
            <h2>Predicted trajectory</h2>
            {sim ? (
              <TrajectoryPlot sim={sim} measured={measured ? { x: measured.x_m, y: measured.y_m } : undefined} />
            ) : (
              <p className="muted">{simError ?? (nums ? 'Computing…' : 'Fix the highlighted parameters.')}</p>
            )}
            {simError && sim && <p className="error small">{simError}</p>}
          </section>
          {sim && <ResultsCard sim={sim} askedFor={parsed?.spec.asked_for ?? []} />}
        </div>
        <div className="wide">
          <VideoPanel
            measured={measured}
            statedHeight={nums ? nums.h : null}
            onMeasured={(m) => {
              setMeasured(m)
              if (m) document.querySelector('.plot-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
          />
        </div>
      </main>

      <footer className="muted small">
        Step 4 (investigate the gap between prediction and measurement) arrives in a later milestone.
      </footer>
    </div>
  )
}
