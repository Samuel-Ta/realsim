// A numerical problem worked out by the formula engine: the answer, how the problem was read (and a
// way to correct the reading), every step typeset, and the checks. Re-solving never involves the AI:
// it calls the formula engine directly with the student's corrected reading.

import { useMemo, useState } from 'react'
import { solveFormulas } from '../api'
import { Tex } from '../components/ui/controls'
import { fmtNum } from '../components/ui/format'
import { Close, Spark } from '../components/ui/icons'
import type { FormulaAnswer, FormulaSolution, QuantityInfo } from './types'

interface Row {
  quantity: string
  value: string
  unit: string
}

const unitLabel = (u: string) => (u === '1' ? '' : u)
const editable = (v: number) => (v !== 0 && (Math.abs(v) >= 1e6 || Math.abs(v) < 1e-3) ? v.toExponential() : String(v))

export function SolutionView({ answer, question, onClose, onOpenTopic }: { answer: FormulaAnswer; question: string; onClose: () => void; onOpenTopic: (sectionId: string) => void }) {
  const [rows, setRows] = useState<Row[]>(() => answer.solution.givens.map((g) => ({ quantity: g.quantity, value: editable(g.value), unit: unitLabel(g.unit) })))
  const [target, setTarget] = useState(answer.solution.target)
  const [solution, setSolution] = useState<FormulaSolution>(answer.solution)
  const [edited, setEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const byId = useMemo(() => new Map(answer.quantities.map((q) => [q.id, q])), [answer.quantities])
  const sameDim = (q: string) => answer.quantities.filter((x) => x.dim === byId.get(q)?.dim)

  const resolve = async () => {
    setBusy(true)
    setError(null)
    try {
      const givens = rows.filter((r) => r.value.trim() !== '').map((r) => ({ quantity: r.quantity, value: Number(r.value), unit: r.unit.trim() || '1' }))
      if (givens.some((g) => !Number.isFinite(g.value))) throw new Error('Every value must be a number.')
      setSolution(await solveFormulas(answer.topic.chapter, givens, target, question))
      setEdited(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const update = (i: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
    setEdited(true)
  }

  const s = solution
  const checksOk = s.checks.length > 0 && s.checks.every((c) => c.ok)
  return (
    <section className="solview" aria-label="Worked solution">
      <div className="sol-head">
        <div>
          <span className="eyebrow">
            {answer.topic.branch_title} · {answer.topic.chapter_title}
          </span>
          <p className="sol-question">{question}</p>
        </div>
        <div className="sol-head-actions">
          <button type="button" className="btn-ghost" onClick={() => onOpenTopic(answer.topic.sections[0] ?? answer.topic.chapter)}>
            Explore this topic
          </button>
          <button type="button" className="icon-btn" aria-label="Close the solution" onClick={onClose}>
            <Close />
          </button>
        </div>
      </div>

      <div className="sol-grid">
        <div className="sol-col sol-main">
          {s.value !== null ? (
            <div className={`answer-card ${checksOk ? 'ok' : 'bad'}`}>
              <span className="eyebrow">{s.target_name}</span>
              <div className="answer-value">
                <Tex tex={s.target_tex} /> <span className="eq-sign">=</span> <b>{fmtNum(s.value, 4)}</b> <span className="answer-unit">{unitLabel(s.unit)}</span>
              </div>
              {s.steps.at(-1)?.alternatives.length ? (
                <p className="muted small">Also possible: {s.steps.at(-1)!.alternatives.map((a) => `${fmtNum(a, 4)} ${unitLabel(s.unit)}`).join(', ')} (the first is shown).</p>
              ) : null}
              <p className={`answer-check ${checksOk ? 'ok' : 'bad'}`}>{checksOk ? `✓ ${s.checks.length} checks passed: units, conditions, and substituting back` : '⚠ A check failed'}</p>
            </div>
          ) : (
            <div className="answer-card bad">
              <span className="eyebrow">Not enough to go on</span>
              <p>{s.message}</p>
            </div>
          )}

          {s.steps.length > 0 && (
            <ol className="sol-steps">
              {s.steps.map((st, i) => (
                <li key={`${st.formula}-${i}`}>
                  <span className="step-n">{i + 1}</span>
                  <div>
                    <h4>
                      {st.title} <span className={`kind kind-${st.kind}`}>{st.kind}</span>
                    </h4>
                    <div className="eq">
                      <Tex tex={st.equation_tex} block />
                    </div>
                    {st.rearranged_tex.replace(/\s/g, '') !== st.equation_tex.replace(/\s/g, '') && (
                      <div className="eq">
                        <Tex tex={st.rearranged_tex} block />
                      </div>
                    )}
                    <div className="eq sub">
                      <Tex tex={st.substituted_tex} block />
                    </div>
                    {st.method === 'numerical' && <p className="tiny muted">Solved numerically (no closed form); the value is checked by substituting back.</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        <aside className="sol-col sol-side">
          <div className="sol-card">
            <span className="eyebrow">How RealSim read it</span>
            <p className="tiny muted">Values come only from your text. Change any of them, or what each one is, and solve again: no AI involved.</p>
            <div className="reading-rows">
                {rows.map((r, i) => (
                  <div key={i} className="reading-row">
                    <select value={r.quantity} aria-label="Quantity" onChange={(e) => update(i, { quantity: e.target.value })}>
                        {[byId.get(r.quantity), ...sameDim(r.quantity).filter((q) => q.id !== r.quantity), ...answer.quantities.filter((q) => q.dim !== byId.get(r.quantity)?.dim)]
                          .filter((q): q is QuantityInfo => !!q)
                          .map((q) => (
                            <option key={q.id} value={q.id}>
                              {q.name}
                            </option>
                          ))}
                    </select>
                    <span className="eq-mark">=</span>
                    <input className="num-in" value={r.value} aria-label="Value" inputMode="decimal" onChange={(e) => update(i, { value: e.target.value })} />
                    <input className="unit-in" value={r.unit} aria-label="Unit" onChange={(e) => update(i, { unit: e.target.value })} />
                    <button type="button" className="icon-btn" aria-label="Remove this value" onClick={() => (setRows((rs) => rs.filter((_, j) => j !== i)), setEdited(true))}>
                      <Close size={14} />
                    </button>
                  </div>
                ))}
            </div>
            <button
              type="button"
              className="link"
              onClick={() => {
                setRows((rs) => [...rs, { quantity: answer.quantities[0]?.id ?? '', value: '', unit: answer.quantities[0]?.unit ?? '' }])
                setEdited(true)
              }}
            >
              + add a value
            </button>
            <label className="find">
              <span>Find</span>
              <select
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value)
                  setEdited(true)
                }}
              >
                {answer.quantities.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-primary" disabled={busy || !edited} onClick={() => void resolve()}>
              <Spark size={14} /> {busy ? 'Solving…' : 'Solve again'}
            </button>
            {error && <p className="error tiny">{error}</p>}
            {s.unused.length > 0 && <p className="tiny muted">Not needed for this answer: {s.unused.map((u) => byId.get(u)?.name ?? u).join(', ')}.</p>}
          </div>

          {(s.assumptions.length > 0 || s.validity.length > 0) && (
            <div className="sol-card">
              <span className="eyebrow">Assumptions</span>
              <ul>
                {s.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
                {s.validity.map((a) => (
                  <li key={a} className="validity">
                    Valid when: {a}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {s.constants.length > 0 && (
            <div className="sol-card">
              <span className="eyebrow">Constants used</span>
              <ul className="consts">
                {s.constants.map((c) => (
                  <li key={c.symbol}>
                    <Tex tex={c.tex} /> = {c.value.toPrecision(6)} {c.unit} <span className="muted">· {c.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="sol-card">
            <span className="eyebrow">Checks</span>
            <ul className="checks-list">
              {s.checks.map((c, i) => (
                <li key={i} className={c.ok ? 'ok' : 'bad'}>
                  {c.ok ? '✓' : '✗'} {c.name}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </section>
  )
}
