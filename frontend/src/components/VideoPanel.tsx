import { useState } from 'react'
import { frameUrl, measureVideo, sampleVideo, uploadVideo } from '../api'
import type { MarkKey, MeasureResponse, Point, VideoInfo } from '../types'
import MarkFrame from './MarkFrame'
import './VideoPanel.css'

const STEPS: { key: MarkKey; title: string; hint: string }[] = [
  { key: 'ball', title: 'Ball', hint: 'Click the middle of the ball. Pick a frame where it is clearly visible.' },
  { key: 'ruler_a', title: 'Ruler end A', hint: 'Click one end of the ruler. Use the magnifier to be exact.' },
  { key: 'ruler_b', title: 'Ruler end B', hint: 'Click the other end of the ruler.' },
  { key: 'table_edge', title: 'Table edge', hint: 'Click the top corner of the table edge the ball leaves from.' },
  { key: 'floor', title: 'Floor', hint: 'Click the floor, for example where a table leg meets it.' },
]

interface Props {
  measured: MeasureResponse | null
  statedHeight: number | null
  onMeasured: (m: MeasureResponse | null) => void
}

export default function VideoPanel({ measured, statedHeight, onMeasured }: Props) {
  const [video, setVideo] = useState<VideoInfo | null>(null)
  const [frame, setFrame] = useState(0)
  const [ballFrame, setBallFrame] = useState(0)
  const [marks, setMarks] = useState<Partial<Record<MarkKey, Point>>>({})
  const [rulerLength, setRulerLength] = useState('0.50')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const active = STEPS.find((s) => !marks[s.key]) ?? null
  const length = Number(rulerLength)
  const ready = !active && length > 0

  const load = async (get: () => Promise<VideoInfo>, label: string) => {
    setBusy(label)
    setError(null)
    try {
      const v = await get()
      setVideo(v)
      setMarks({})
      setRulerLength('0.50')
      onMeasured(null)
      // Start mid-video: the ball is usually in flight there, which makes it easy to mark.
      const mid = Math.floor(v.frame_count / 3)
      setFrame(mid)
      setBallFrame(mid)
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
    onMeasured(null)
  }

  const clear = (key: MarkKey) => {
    setMarks((m) => {
      const next = { ...m }
      delete next[key]
      return next
    })
    onMeasured(null)
  }

  const run = async () => {
    if (!video || !ready) return
    setBusy('Tracking the ball in every frame…')
    setError(null)
    try {
      const m = marks as Record<MarkKey, Point>
      onMeasured(await measureVideo(video.video_id, { ...m, frame_index: ballFrame, ruler_length_m: length }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="card video-card">
      <h2>2. Record</h2>
      <div className="row">
        <label className="file-button">
          <input
            type="file"
            accept="video/*"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) load(() => uploadVideo(f), 'Uploading video…')
              e.target.value = ''
            }}
          />
          Upload a video
        </label>
        <button type="button" onClick={() => load(sampleVideo, 'Making a sample video…')} disabled={!!busy}>
          Try a sample video
        </button>
        {busy && <span className="muted small">{busy}</span>}
      </div>
      {!video && (
        <p className="muted small">
          Film the ball leaving the table side-on, with the phone on a stand, a ruler upright in the same plane as the
          ball's path, and good light. A brightly coloured ball works best.
        </p>
      )}
      {error && <p className="error small">{error}</p>}

      {video && (
        <>
          <p className="muted small">
            {video.synthetic ? 'Synthetic sample: motion known exactly. ' : ''}
            {video.width}×{video.height}, {video.fps.toFixed(video.fps % 1 ? 2 : 0)} fps, {video.frame_count} frames (
            {video.duration_s.toFixed(2)} s)
          </p>
          <div className="video-layout">
            <div className="video-frame">
              <MarkFrame
                src={frameUrl(video.video_id, frame)}
                width={video.width}
                height={video.height}
                marks={marks}
                active={active?.key ?? null}
                tracked={measured ? { x: measured.x_px, y: measured.y_px } : undefined}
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
                      onMeasured(null)
                    }}
                  />
                  <span>m</span>
                </div>
              </div>
              <div className="row">
                <button type="button" className="primary" disabled={!ready || !!busy} onClick={run}>
                  Track ball
                </button>
                {Object.keys(marks).length > 0 && (
                  <button type="button" className="link" onClick={() => setMarks({})}>
                    clear marks
                  </button>
                )}
              </div>
            </div>
          </div>

          {measured && <MeasuredSummary m={measured} statedHeight={statedHeight} />}
        </>
      )}
    </section>
  )
}

function MeasuredSummary({ m, statedHeight }: { m: MeasureResponse; statedHeight: number | null }) {
  const h = m.table_height_m
  return (
    <div className="measured-summary">
      <dl className="results">
        <div>
          <dt>Ball found</dt>
          <dd>
            {m.frames_found} / {m.frames_total} frames
          </dd>
        </div>
        <div>
          <dt>Scale (from ruler)</dt>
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
      </dl>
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
