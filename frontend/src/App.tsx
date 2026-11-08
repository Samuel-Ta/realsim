import { useEffect, useMemo, useState } from 'react'
import { ApiError, compare, getHealth, parseProblem, simulate } from './api'
import Buddy from './components/Buddy'
import CompareCard from './components/CompareCard'
import InvestigatePanel from './components/InvestigatePanel'
import MysteryCard from './components/MysteryCard'
import PhysicsReplay from './components/PhysicsReplay'
import ParameterPanel, { type Field, type Provenance, type Values } from './components/ParameterPanel'
import ProblemInput from './components/ProblemInput'
import ResultsCard from './components/ResultsCard'
import TrajectoryPlot from './components/TrajectoryPlot'
import VideoPanel from './components/VideoPanel'
import type {
  CompareRequest,
  CompareResponse,
  MeasureResponse,
  MysteryCase,
  ParsedProblem,
  Prediction,
  SimulateResponse,
  Trial,
} from './types'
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
  const [trials, setTrials] = useState<Trial[]>([])
  const [mystery, setMystery] = useState<MysteryCase | null>(null)
  const [comparison, setComparison] = useState<{ req: CompareRequest; res?: CompareResponse; error?: string } | null>(null)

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

  // The plotted prediction's inputs and where each came from, for the comparison.
  const prediction = useMemo<Prediction | null>(() => {
    const { nums } = validate(values)
    if (!nums) return null
    const fromRamp = provenance.v0 === 'ramp' && parsed !== null
    return {
      table_height_m: nums.h,
      launch_speed_m_s: nums.v0,
      g_m_s2: nums.g,
      g_source: provenance.g === 'problem' ? 'given' : provenance.g === 'edited' ? 'entered' : 'assumed',
      launch_speed_source: provenance.v0 === 'problem' ? 'given' : fromRamp ? parsed.launch_speed_source : 'entered',
      ramp_height_m: fromRamp ? parsed.ramp_height_m : null,
    }
  }, [values, provenance, parsed])

  const compareReq = useMemo<CompareRequest | null>(() => {
    const fits = trials.flatMap((t) => (t.m.fit ? [t.m.fit] : []))
    return prediction && fits.length ? { prediction, trials: fits } : null
  }, [prediction, trials])

  // Prediction meets measurement: re-compare whenever either side changes.
  useEffect(() => {
    if (!compareReq) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      compare(compareReq, ctrl.signal)
        .then((res) => setComparison({ req: compareReq, res }))
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setComparison({ req: compareReq, error: e.message })
        })
    }, 150)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [compareReq])
  const current = comparison && comparison.req === compareReq ? comparison : null

  // One tracked video = one trial; re-tracking the same video replaces its trial.
  const onMeasured = (videoId: string, m: MeasureResponse | null) => {
    setTrials((ts) => {
      const i = ts.findIndex((t) => t.videoId === videoId)
      if (!m) return i < 0 ? ts : ts.filter((t) => t.videoId !== videoId)
      const trial = { videoId, n: i >= 0 ? ts[i].n : Math.max(0, ...ts.map((t) => t.n)) + 1, m }
      return i >= 0 ? ts.map((t, j) => (j === i ? trial : t)) : [...ts, trial]
    })
    if (m) document.querySelector('.plot-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // A mystery experiment brings its own problem: its stated values become the prediction.
  const onMystery = (c: MysteryCase | null) => {
    setMystery(c)
    if (!c) return
    setTrials([])
    setParsed(null)
    setValues({ h: round(c.stated.table_height_m), v0: round(c.stated.launch_speed_m_s), g: round(c.stated.g_m_s2) })
    setProvenance({ h: 'problem', v0: 'problem', g: 'assumed' })
  }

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
              <TrajectoryPlot sim={sim} trials={trials} />
            ) : (
              <p className="muted">{simError ?? (nums ? 'Computing…' : 'Fix the highlighted parameters.')}</p>
            )}
            {simError && sim && <p className="error small">{simError}</p>}
          </section>
          {sim && <ResultsCard sim={sim} askedFor={parsed?.spec.asked_for ?? []} />}
        </div>
        <div className="wide">
          <VideoPanel trials={trials} statedHeight={nums ? nums.h : null} onMeasured={onMeasured} onMystery={onMystery} />
        </div>
        <div className="wide">
          <CompareCard
            trials={trials}
            comparison={current?.res ?? null}
            error={current?.error ?? null}
            predictionReady={prediction !== null}
            onRemoveTrial={(id) => onMeasured(id, null)}
          />
        </div>
        {mystery && (
          <div className="wide">
            <MysteryCard key={mystery.video.video_id} mystery={mystery} trials={trials} comparison={current?.res ?? null} />
          </div>
        )}
        <div className="wide">
          <PhysicsReplay trials={trials} sim={sim} />
        </div>
        <div className="wide">
          <InvestigatePanel request={compareReq} comparison={current?.res ?? null} llmStatus={llmStatus} />
        </div>
      </main>

      <Buddy trials={trials} request={compareReq} comparison={current?.res ?? null} sim={sim} llmStatus={llmStatus} />

      <footer className="muted small">
        Physics, tracking, fitting and uncertainties are computed by deterministic code. The AI only reads the problem and
        explains the measured evidence.
      </footer>
    </div>
  )
}
