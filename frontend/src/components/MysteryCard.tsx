import { useState } from 'react'
import { revealMystery } from '../api'
import type { CompareResponse, MysteryCase, MysteryReveal, Trial } from '../types'

// A mystery experiment: the student measures, compares and investigates as
// usual, then names what (if anything) was different from the stated problem.

interface Props {
  mystery: MysteryCase
  trials: Trial[]
  comparison: CompareResponse | null
}

export default function MysteryCard({ mystery, trials, comparison }: Props) {
  const [guess, setGuess] = useState('')
  const [result, setResult] = useState<MysteryReveal | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const measured = trials.some((t) => t.videoId === mystery.video.video_id && t.m.fit)

  const label = (id: string) =>
    comparison?.rows.find((r) => r.id === id)?.quantity ?? comparison?.checks.find((c) => c.id === id)?.title ?? id

  const reveal = async () => {
    setBusy(true)
    setError(null)
    try {
      setResult(await revealMystery(mystery.video.video_id, guess))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card mystery-card">
      <h2>
        Mystery experiment <span className="badge">simulated video</span>
      </h2>
      <p className="mystery-problem">{mystery.problem}</p>
      <p className="small muted">
        The prediction above uses these values. Something about the real experiment may be different from what the problem says,
        or nothing may be. Measure the video in step 2 (the ruler is {mystery.ruler_length_m} m), compare, and use the checks and
        the investigator. Then decide.
      </p>
      {!result ? (
        <>
          <div className="param">
            <label htmlFor="mystery-guess">What was different?</label>
            <select id="mystery-guess" value={guess} onChange={(e) => setGuess(e.target.value)}>
              <option value="" disabled>
                Pick your answer…
              </option>
              {mystery.suspects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
          <div className="row">
            <button type="button" className="primary" disabled={!guess || busy} onClick={reveal}>
              Reveal the answer
            </button>
            {!measured && <span className="small muted">Tip: measure the video first; the evidence is in step 3.</span>}
          </div>
          {error && <p className="error small">{error}</p>}
        </>
      ) : (
        <div className={`mystery-result ${result.correct ? 'right' : 'wrong'}`}>
          <p className="verdict-line">
            {result.correct ? '✓ Correct!' : '✗ Not quite.'} The answer: <strong>{result.answer_title}</strong>
          </p>
          <p>{result.explanation}</p>
          <p className="small">
            <span className="muted">Where it shows: </span>
            {result.evidence.map((e) => (
              <span key={e} className="chip evidence-chip">
                {label(e)}
              </span>
            ))}
          </p>
        </div>
      )}
    </section>
  )
}
