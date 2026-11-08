import { useState } from 'react'
import { frameUrl, measureVideo, sampleVideo, startMystery, suggestBall, uploadVideo } from '../api'
import { withSigma } from '../format'
import type { BallSuggestion, MarkKey, MeasureResponse, MysteryCase, Point, Trial, VideoInfo } from '../types'
import MarkFrame from './MarkFrame'
import './VideoPanel.css'

const ALL_STEPS: { key: MarkKey; title: string; hint: string; rulerOnly?: boolean }[] = [
  { key: 'ball', title: 'Ball', hint: 'Click the middle of the ball, in a frame where it is flying.' },
  { key: 'ruler_a', title: 'Ruler end A', hint: 'Click one end of the ruler. Use the magnifier to be exact.', rulerOnly: true },
  { key: 'ruler_b', title: 'Ruler end B', hint: 'Click the other end of the ruler.', rulerOnly: true },
  { key: 'table_edge', title: 'Table edge', hint: 'Click the top corner of the table edge the ball leaves from.' },
  { key: 'floor', title: 'Floor', hint: 'Click the floor under the ball\'s path, for example where it lands.' },
]

type ScaleMode = 'ball' | 'ruler'

// Regulation sizes: diameter and a 1-sigma spread between real balls (metres).
const BALLS: { id: string; name: string; d: number; sigma: number }[] = [
  { id: 'tennis', name: 'Tennis ball (6.7 cm)', d: 0.067, sigma: 0.001 },
  { id: 'golf', name: 'Golf ball (4.3 cm)', d: 0.0427, sigma: 0.0002 },
  { id: 'pingpong', name: 'Ping-pong ball (4.0 cm)', d: 0.04, sigma: 0.0002 },
  { id: 'baseball', name: 'Baseball (7.4 cm)', d: 0.074, sigma: 0.001 },
  { id: 'cricket', name: 'Cricket ball (7.2 cm)', d: 0.072, sigma: 0.001 },
  { id: 'football', name: 'Football, size 5 (22 cm)', d: 0.22, sigma: 0.003 },
  { id: 'basketball', name: 'Basketball, size 7 (24 cm)', d: 0.24, sigma: 0.003 },
]

interface Props {
  trials: Trial[]
  statedHeight: number | null
  onMeasured: (videoId: string, m: MeasureResponse | null) => void
  onMystery: (c: MysteryCase | null) => void // a mystery experiment started, or another video replaced it
}

export default function VideoPanel({ trials, statedHeight, onMeasured, onMystery }: Props) {
  const [video, setVideo] = useState<VideoInfo | null>(null)
  const [frame, setFrame] = useState(0)
  const [ballFrame, setBallFrame] = useState(0)
  const [marks, setMarks] = useState<Partial<Record<MarkKey, Point>>>({})
  const [scaleMode, setScaleMode] = useState<ScaleMode>('ball')
  const [ballType, setBallType] = useState('tennis')
  const [customDiameter, setCustomDiameter] = useState('6.0') // cm
  const [rulerLength, setRulerLength] = useState('0.50')
  const [rulerSigma, setRulerSigma] = useState('0.0005')
  const [captureFps, setCaptureFps] = useState('') // empty: trust the file
  const [suggestion, setSuggestion] = useState<BallSuggestion | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const trial = video ? trials.find((t) => t.videoId === video.video_id) : undefined
  const measured = trial?.m ?? null
  const STEPS = ALL_STEPS.filter((s) => scaleMode === 'ruler' || !s.rulerOnly)
  const active = STEPS.find((s) => !marks[s.key]) ?? null
  const shownMarks = Object.fromEntries(STEPS.flatMap((s) => (marks[s.key] ? [[s.key, marks[s.key]]] : []))) as typeof marks
  const preset = BALLS.find((b) => b.id === ballType)
  const diameter = preset ? preset.d : Number(customDiameter) / 100
  const diameterSigma = preset ? preset.sigma : 0.002
  const length = Number(rulerLength)
  const sigma = Number(rulerSigma)
  const fpsOk = captureFps === '' || Number(captureFps) > 0
  const ready = !active && fpsOk && (scaleMode === 'ruler' ? length > 0 && sigma > 0 : diameter > 0)
  const invalidate = () => {
    if (video) onMeasured(video.video_id, null)
  }

  const load = async (get: () => Promise<VideoInfo>, label: string) => {
    setBusy(label)
    setError(null)
    try {
      const v = await get()
      setVideo(v)
      setMarks({})
      setRulerLength('0.50')
      setRulerSigma('0.0005')
      setCaptureFps('')
      // The sample has a ruler in the shot; for real videos the ball itself is enough.
      setScaleMode(v.synthetic ? 'ruler' : 'ball')
      if (v.truth) {
        setBallType('other')
        setCustomDiameter(String(v.truth.ball_diameter * 100))
      }
      // Start mid-video: the ball is usually in flight there, which makes it easy to mark.
      const mid = Math.floor(v.frame_count / 3)
      setFrame(mid)
      setBallFrame(mid)
      // Point the way: if RealSim can see the ball, jump to it and ring it.
      setSuggestion(null)
      suggestBall(v.video_id)
        .then((s) => {
          setSuggestion(s)
          if (s) {
            setFrame(s.frame_index)
            setBallFrame(s.frame_index)
          }
        })
        .catch(() => setSuggestion(null))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const mark = (p: Point) => {
    if (!active) return
    if (active.key === 'ball') setBallFrame(frame)
    setMarks((m) => ({ ...m, [active.key]: p }))
    if (video) onMeasured(video.video_id, null)
  }

  const clear = (key: MarkKey) => {
    setMarks((m) => {
      const next = { ...m }
      delete next[key]
      return next
    })
    if (video) onMeasured(video.video_id, null)
  }

  const run = async () => {
    if (!video || !ready) return
    setBusy('Tracking the ball in every frame…')
    setError(null)
    try {
      const m = marks as Record<MarkKey, Point>
      const common = { frame_index: ballFrame, ball: m.ball, table_edge: m.table_edge, floor: m.floor }
      const scale =
        scaleMode === 'ruler'
          ? { ruler_a: m.ruler_a, ruler_b: m.ruler_b, ruler_length_m: length, ruler_sigma_m: sigma }
          : { ball_diameter_m: diameter, ball_diameter_sigma_m: diameterSigma }
      const timing = captureFps ? { capture_fps: Number(captureFps) } : {}
      onMeasured(video.video_id, await measureVideo(video.video_id, { ...common, ...scale, ...timing }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="card video-card">
      <h2>2. Record</h2>
      {trials.length > 0 && (
        <p className="small muted">
          {trials.length} trial{trials.length > 1 ? 's' : ''} so far. Upload another throw of the same set-up to add a trial.
        </p>
      )}
      <div className="row">
        <label className="file-button">
          <input
            type="file"
            accept="video/*"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f)
                load(async () => {
                  onMystery(null)
                  return uploadVideo(f)
                }, 'Uploading video…')
              e.target.value = ''
            }}
          />
          Upload a video
        </label>
        <button type="button" onClick={() =>
            load(async () => {
              onMystery(null)
              return sampleVideo()
            }, 'Making a sample video…')
          } disabled={!!busy}>
          Try a sample video
        </button>
        <button
          type="button"
          onClick={() =>
            load(async () => {
              const c = await startMystery()
              onMystery(c)
              return c.video
            }, 'Setting up a mystery experiment…')
          }
          disabled={!!busy}
        >
          Try a mystery experiment
        </button>
        {busy && <span className="muted small">{busy}</span>}
      </div>
      {!video && (
        <p className="muted small">
          Prop your phone up side-on, keep the whole flight in view, and roll a ball off a table. That's all you need. A
          ruler in the shot makes the result tighter, and filming from further back helps.
        </p>
      )}
      {error && <p className="error small">{error}</p>}

      {video && (
        <>
          <p className="muted small">
            {video.truth &&
              `Synthetic sample, made with g = ${video.truth.g} m/s², v₀ = ${video.truth.v0} m/s, h = ${video.truth.h} m. ` +
                'Check that the measurement agrees with these within its uncertainty. '}
            {video.width}×{video.height}, {video.fps.toFixed(video.fps % 1 ? 2 : 0)} fps, {video.frame_count} frames (
            {video.duration_s.toFixed(2)} s)
          </p>
          <div className="video-layout">
            <div className="video-frame">
              <MarkFrame
                src={frameUrl(video.video_id, frame)}
                width={video.width}
                height={video.height}
                marks={shownMarks}
                active={active?.key ?? null}
                tracked={measured ? { x: measured.x_px, y: measured.y_px } : undefined}
                suggest={active?.key === 'ball' && suggestion && suggestion.frame_index === frame ? suggestion : null}
                onMark={mark}
              />
              <label className="frame-slider">
                <span className="small muted">
                  Frame {frame + 1} / {video.frame_count}
                </span>
                <input
                  type="range"
                  min={0}
                  max={video.frame_count - 1}
                  value={frame}
                  onChange={(e) => setFrame(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="steps">
              <ol>
                {STEPS.map((s) => (
                  <li key={s.key} className={marks[s.key] ? 'done' : active?.key === s.key ? 'current' : undefined}>
                    <span>{s.title}</span>
                    {marks[s.key] ? (
                      <button type="button" className="link" onClick={() => clear(s.key)}>
                        redo
                      </button>
                    ) : (
                      active?.key === s.key && <p className="small muted">{s.hint}</p>
                    )}
                  </li>
                ))}
              </ol>
              <div className="param scale-choice">
                <label htmlFor="scale-mode">Get the scale from</label>
                <select
                  id="scale-mode"
                  value={scaleMode}
                  onChange={(e) => {
                    setScaleMode(e.target.value as ScaleMode)
                    invalidate()
                  }}
                >
                  <option value="ball">The ball's size (no ruler needed)</option>
                  <option value="ruler">A ruler in the shot (more precise)</option>
                </select>
              </div>
              {scaleMode === 'ball' && (
                <div className="param">
                  <label htmlFor="ball-type">Which ball?</label>
                  <select
                    id="ball-type"
                    value={ballType}
                    onChange={(e) => {
                      setBallType(e.target.value)
                      invalidate()
                    }}
                  >
                    {BALLS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                    <option value="other">Another ball…</option>
                  </select>
                  {ballType === 'other' && (
                    <div className="input-unit custom-ball">
                      <input
                        id="ball-diameter"
                        aria-label="Ball diameter"
                        type="number"
                        step="0.1"
                        min="0"
                        value={customDiameter}
                        onChange={(e) => {
                          setCustomDiameter(e.target.value)
                          invalidate()
                        }}
                      />
                      <span>cm across</span>
                    </div>
                  )}
                </div>
              )}
              {scaleMode === 'ruler' && (
                <>
              <div className="param">
                <label htmlFor="ruler-len">Ruler length (A to B)</label>
                <div className="input-unit">
                  <input
                    id="ruler-len"
                    type="number"
                    step="0.01"
                    min="0"
                    value={rulerLength}
                    onChange={(e) => {
                      setRulerLength(e.target.value)
                      if (video) onMeasured(video.video_id, null)
                    }}
                  />
                  <span>m</span>
                </div>
              </div>
              <div className="param">
                <label htmlFor="ruler-sigma">± uncertainty of that length</label>
                <div className="input-unit">
                  <input
                    id="ruler-sigma"
                    type="number"
                    step="0.0005"
                    min="0"
                    value={rulerSigma}
                    onChange={(e) => {
                      setRulerSigma(e.target.value)
                      if (video) onMeasured(video.video_id, null)
                    }}
                  />
                  <span>m</span>
                </div>
                <p className="small muted">0.0005 m for a metre stick. Use the stated uncertainty for a scale given in a video.</p>
              </div>
                </>
              )}
              <details className="small slow-motion" open={captureFps !== ''}>
                <summary>Recorded in slow motion?</summary>
                <p className="muted">
                  The file says {video.fps.toFixed(video.fps % 1 ? 2 : 0)} fps. If it was really recorded faster, enter that rate. A wrong
                  rate makes g badly wrong.
                </p>
                <div className="input-unit">
                  <input
                    id="capture-fps"
                    aria-label="Real recording frame rate"
                    type="number"
                    min="0"
                    step="1"
                    placeholder={video.fps.toFixed(0)}
                    value={captureFps}
                    onChange={(e) => {
                      setCaptureFps(e.target.value)
                      invalidate()
                    }}
                  />
                  <span>fps</span>
                </div>
              </details>
              <div className="row">
                <button type="button" className="primary" disabled={!ready || !!busy} onClick={run}>
                  Track ball
                </button>
                {Object.keys(marks).length > 0 && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setMarks({})
                      if (video) onMeasured(video.video_id, null)
                    }}
                  >
                    clear marks
                  </button>
                )}
              </div>
            </div>
          </div>

          {measured && trial && <MeasuredSummary m={measured} n={trial.n} statedHeight={statedHeight} />}
        </>
      )}
    </section>
  )
}

function MeasuredSummary({ m, n, statedHeight }: { m: MeasureResponse; n: number; statedHeight: number | null }) {
  const h = m.table_height_m
  const fit = m.fit
  return (
    <div className="measured-summary">
      <h3>Trial {n}</h3>
      <dl className="results">
        <div>
          <dt>Ball found</dt>
          <dd>
            {m.frames_found} / {m.frames_total} frames
          </dd>
        </div>
        <div>
          <dt>Scale (from {m.fit?.scale_source === 'ball' ? 'the ball' : 'ruler'})</dt>
          <dd>
            {(m.m_per_px * 1000).toFixed(3)} mm/px <small>± {(m.scale_rel_sigma * 100).toFixed(1)}%</small>
          </dd>
        </div>
        <div>
          <dt>
            Table height <span className="badge badge-measured">measured</span>
          </dt>
          <dd>
            {h.value.toFixed(3)} <small>± {h.sigma.toFixed(3)} m</small>
          </dd>
        </div>
        {fit && (
          <>
            <div>
              <dt>
                g from the fit <span className="badge badge-measured">measured</span>
              </dt>
              <dd>
                {withSigma(fit.g.value, fit.g.sigma)} <small>m/s²</small>
              </dd>
            </div>
            <div>
              <dt>
                Launch speed v₀ <span className="badge badge-measured">measured</span>
              </dt>
              <dd>
                {withSigma(fit.v0.value, fit.v0.sigma)} <small>m/s</small>
              </dd>
            </div>
          </>
        )}
      </dl>
      {fit ? (
        <p className="small muted">
          Fitted to {fit.n_points} in-flight frames (filled dots in the plot); points sit {fit.residual_rms_px.toFixed(2)} px from
          the fitted parabola on average. {fit.notes.join(' ')}
        </p>
      ) : (
        <p className="warn small">The flight could not be fitted: {m.fit_error}</p>
      )}
      {statedHeight !== null && (
        <p className="small muted">
          Stated table height: {statedHeight.toFixed(3)} m. The prediction keeps using the stated value; measured values
          never change the model.
        </p>
      )}
      <details className="small muted">
        <summary>Measurement assumptions</summary>
        <ul>
          {m.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </details>
    </div>
  )
}
