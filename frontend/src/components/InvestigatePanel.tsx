import { useState } from 'react'
import { askFollowUp, investigate } from '../api'
import type { AnswerResult, CompareRequest, CompareResponse, InvestigationResult, QA } from '../types'

// Step 4: the AI explains the gap. It only sees the comparison's evidence, and
// the backend checks its answer (cited evidence, 'likely' only with direct
// evidence, numbers that are not in the evidence). Results belong to the
// comparison they were made for; a new comparison hides them.

interface Props {
  request: CompareRequest | null
  comparison: CompareResponse | null
  llmStatus: string | null // why the AI is unavailable, or null if ready
}

interface Answered extends QA {
  result: AnswerResult
}

const LIKELIHOOD_ORDER = { likely: 0, possible: 1, unlikely: 2 }

export default function InvestigatePanel({ request, comparison, llmStatus }: Props) {
  const [result, setResult] = useState<{ req: CompareRequest; res: InvestigationResult } | null>(null)
  const [thread, setThread] = useState<{ req: CompareRequest; items: Answered[] } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [question, setQuestion] = useState('')

  const current = result && result.req === request ? result.res : null
  const answers = thread && thread.req === request ? thread.items : []

  const label = (id: string) =>
    comparison?.rows.find((r) => r.id === id)?.quantity ??
    comparison?.checks.find((c) => c.id === id)?.title ??
    comparison?.limitations.find((l) => l.id === id)?.text ??
    id

  const run = async () => {
    if (!request) return
    setBusy('The AI is reading the evidence… (the local model can take about a minute)')
    setError(null)
    try {
      setResult({ req: request, res: await investigate(request) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const ask = async () => {
    const q = question.trim()
    if (!request || !q) return
    setBusy('Thinking about your question…')
    setError(null)
    try {
      const history = answers.map(({ question, answer }) => ({ question, answer }))
      const res = await askFollowUp(request, current?.investigation ?? null, history, q)
      setThread({ req: request, items: [...answers, { question: q, answer: res.answer, result: res }] })
      setQuestion('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const Evidence = ({ ids }: { ids: string[] }) => (
    <span className="evidence">
      {ids.map((id) => (
        <span key={id} className="chip evidence-chip" title={id}>
          {label(id)}
        </span>
      ))}
    </span>
  )

  return (
    <section className="card investigate-card">
      <h2>4. Investigate</h2>
      {!request ? (
        <p className="muted small">Once a trial is compared, the AI investigator can explain the gap between theory and measurement.</p>
      ) : (
        <>
          <p className="muted small">
            The AI sees only the comparison above (values, uncertainties, checks and known limitations). It suggests causes, it
            does not decide them.
          </p>
          <div className="row">
            <button type="button" className="primary" onClick={run} disabled={!!busy || !!llmStatus}>
              {current ? 'Investigate again' : 'Investigate the gap'}
            </button>
            {busy && <span className="muted small">{busy}</span>}
          </div>
          {llmStatus && (
            <p className="warn small" title={llmStatus}>
              The AI investigator isn't available here. RealSim's own list of possible causes is below.
            </p>
          )}
          {error && <p className="error small">{error}</p>}

          {current && (
            <div className="investigation">
              <h3>What the measurement shows</h3>
              <p className="summary">{current.investigation.summary}</p>
              <h3>
                Possible causes <span className="badge">suggested by AI, checked by RealSim</span>
              </h3>
              {current.investigation.causes.length === 0 && (
                <p className="small muted">No cause suggested: there is no disagreement for one to explain.</p>
              )}
              {current.investigation.causes.length > 0 && (
                <ol className="causes">
                  {[...current.investigation.causes]
                    .sort((a, b) => LIKELIHOOD_ORDER[a.likelihood] - LIKELIHOOD_ORDER[b.likelihood])
                    .map((c, i) => (
                      <li key={i}>
                        <div className="cause-head">
                          <strong>{c.title}</strong>
                          <span className={`badge likelihood-${c.likelihood}`}>{c.likelihood}</span>
                        </div>
                        <p>{c.explanation}</p>
                        <p className="small">
                          <span className="muted">Evidence: </span>
                          <Evidence ids={c.evidence} />
                        </p>
                        <p className="small">
                          <span className="muted">How to test it: </span>
                          {c.test}
                        </p>
                      </li>
                    ))}
                </ol>
              )}
              <p className="next-trial">
                <strong>Next trial:</strong> {current.investigation.next_trial}
              </p>
              <p className="small muted">
                <strong>What this data can't tell:</strong> {current.investigation.caveat}
              </p>
              {current.unsupported_numbers.length > 0 && (
                <p className="warn small">
                  This explanation quotes numbers that are not in the measurement ({current.unsupported_numbers.join(', ')}). Treat
                  them with suspicion.
                </p>
              )}
              {current.guards.length > 0 && (
                <p className="small muted guards">RealSim's checks on this answer: {current.guards.join(' ')}</p>
              )}

              <div className="follow-up">
                {answers.map((a, i) => (
                  <div key={i} className="qa">
                    <p className="q">{a.question}</p>
                    <p className="a">{a.answer}</p>
                    {a.result.evidence.length > 0 && (
                      <p className="small">
                        <span className="muted">Evidence: </span>
                        <Evidence ids={a.result.evidence} />
                      </p>
                    )}
                    {a.result.unsupported_numbers.length > 0 && (
                      <p className="warn small">
                        Quotes numbers not in the measurement: {a.result.unsupported_numbers.join(', ')}.
                      </p>
                    )}
                  </div>
                ))}
                <form
                  className="ask"
                  onSubmit={(e) => {
                    e.preventDefault()
                    ask()
                  }}
                >
                  <input
                    type="text"
                    placeholder="Ask a follow-up, e.g. “Could my phone's angle have caused this?”"
                    value={question}
                    maxLength={1000}
                    onChange={(e) => setQuestion(e.target.value)}
                    aria-label="Follow-up question"
                  />
                  <button type="submit" disabled={!!busy || !question.trim()}>
                    Ask
                  </button>
                </form>
              </div>
            </div>
          )}

          {comparison && comparison.candidates.length > 0 && (
            <details className="small candidates" open={!!llmStatus}>
              <summary>Possible causes worked out by RealSim (no AI)</summary>
              <ul>
                {comparison.candidates.map((c) => (
                  <li key={c.id}>
                    {c.cause[0].toUpperCase() + c.cause.slice(1)}{' '}
                    <span className={`badge ${c.strength === 'direct' ? 'likelihood-likely' : ''}`}>
                      {c.strength === 'direct' ? 'direct evidence' : 'weak evidence'}
                    </span>{' '}
                    <Evidence ids={c.evidence} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  )
}
