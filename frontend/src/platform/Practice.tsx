// Practice questions and chapter quizzes. Questions come from the backend with fresh numbers; marking
// is done there too (units, tolerance, a diagnosis of the usual slips). No AI is involved.
//
// Practice mode: one question at a time, as many attempts as you like, a hint and the worked solution
// on request. Quiz mode: a set of questions, one attempt each, a score and a review at the end.

import { useCallback, useEffect, useState } from 'react'
import { checkPractice, generatePractice } from '../api'
import { Tex } from '../components/ui/controls'
import { fmtNum } from '../components/ui/format'
import { Spark } from '../components/ui/icons'
import type { FormulaSolution, PracticeQuestion, PracticeResult } from './types'

const unitText = (u: string) => (u === '1' ? '' : u)
const shown = (v: number) => {
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const [m, e] = v.toExponential(3).split('e')
    return (
      <>
        {Number(m)} × 10<sup>{Number(e)}</sup>
      </>
    )
  }
  return <>{fmtNum(v, 4)}</>
}

function Steps({ solution }: { solution: FormulaSolution }) {
  return (
    <div className="pr-solution">
      <span className="eyebrow">Worked solution</span>
      {solution.steps.map((st, i) => (
        <div key={i}>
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
        </div>
      ))}
    </div>
  )
}

function QuestionCard({ q, quiz, onDone }: { q: PracticeQuestion; quiz: boolean; onDone: (correct: boolean, result: PracticeResult) => void }) {
  const [value, setValue] = useState('')
  const [unit, setUnit] = useState(unitText(q.answer_unit))
  const [result, setResult] = useState<PracticeResult | null>(null)
  const [hint, setHint] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [locked, setLocked] = useState(false) // quiz: one attempt; practice: locked once correct or revealed

  const submit = async (reveal = false) => {
    const v = Number(value.replace(/\s/g, '').replace(/×10\^?|x10\^?|\*10\^/i, 'e'))
    if (!reveal && (value.trim() === '' || !Number.isFinite(v))) {
      setError('Type a number, e.g. 3.2 or 4.5e-3.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await checkPractice({ formula: q.formula, target: q.target, givens: q.givens.map((g) => ({ symbol: g.symbol, value: g.value, unit: g.unit })), value: Number.isFinite(v) ? v : 0, unit: unit.trim(), reveal: reveal || quiz, answer_unit: q.answer_unit })
      setResult(reveal && !r.correct ? { ...r, verdict: 'revealed', message: '' } : r)
      if (r.correct || reveal || quiz) {
        setLocked(true)
        onDone(r.correct && !reveal, r)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pr-card">
      {!quiz && <span className="eyebrow">{q.title}</span>}
      <table className="pr-givens">
        <tbody>
          {q.givens.map((g) => (
            <tr key={g.symbol}>
              <td className="sym">
                <Tex tex={g.tex} />
              </td>
              <td>{g.name}</td>
              <td className="num">
                {shown(g.value)} {unitText(g.unit)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pr-find">
        Find the <b>{q.target_name}</b> <Tex tex={q.target_tex} />.
      </p>
      {(q.notes.length > 0 || q.constants.length > 0) && (
        <p className="tiny muted">
          {[...q.notes, ...q.constants.map((c) => `${c.name} = ${c.value.toPrecision(4)} ${c.unit}`)].join(' · ')}
        </p>
      )}
      <form
        className="pr-answer"
        onSubmit={(e) => {
          e.preventDefault()
          if (!locked) void submit()
        }}
      >
        <input className="num-in" inputMode="decimal" placeholder="your answer" aria-label="Your answer" value={value} disabled={locked} onChange={(e) => setValue(e.target.value)} />
        <input className="unit-in" placeholder="unit" aria-label="Unit" value={unit} disabled={locked} onChange={(e) => setUnit(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={busy || locked}>
          <Spark size={14} /> Check
        </button>
      </form>
      {error && <p className="error tiny">{error}</p>}
      {result && result.verdict !== 'revealed' && (
        <p className={`pr-feedback ${result.correct ? 'ok' : 'bad'}`} role="status">
          {result.correct ? '✓ ' : '✗ '}
          {result.message}
        </p>
      )}
      {!quiz && !locked && (
        <div className="pr-help">
          <button type="button" className="link" onClick={() => setHint(true)}>
            Show a hint
          </button>
          <button type="button" className="link" onClick={() => void submit(true)}>
            Show the solution
          </button>
        </div>
      )}
      {hint && !result?.solution && (
        <div className="pr-hint">
          <span className="eyebrow">Hint: start from</span>
          <div className="eq">
            <Tex tex={result?.hint ?? q.hint_tex} block />
          </div>
        </div>
      )}
      {result?.solution && (
        <>
          {result.answer && (
            <p className="pr-truth">
              Answer: <b>{shown(result.answer.value)}</b> {unitText(result.answer.unit)}
            </p>
          )}
          <Steps solution={result.solution} />
        </>
      )}
    </div>
  )
}

interface Mark {
  correct: boolean
  answer: number | null
  unit: string
}

export function Practice({ topic, quiz = false, count = 5 }: { topic: string; quiz?: boolean; count?: number }) {
  const [questions, setQuestions] = useState<PracticeQuestion[]>([])
  const [index, setIndex] = useState(0)
  const [marks, setMarks] = useState<(Mark | null)[]>([])
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  const [empty, setEmpty] = useState(false)

  const load = useCallback(
    () =>
      generatePractice(topic, quiz ? count : 1)
        .then((r) => {
          setEmpty(r.questions.length === 0)
          setQuestions(r.questions)
          setMarks(r.questions.map(() => null))
          setIndex(0)
          setRound((n) => n + 1)
          setError(null)
        })
        .catch((e: Error) => setError(e.message)),
    [topic, quiz, count],
  )
  useEffect(() => {
    void load()
  }, [load])

  if (error) return <p className="error">{error}</p>
  if (empty) return <p className="muted">No practice questions for this topic yet: it has no validated equations to build them from.</p>
  if (!questions.length) return <p className="muted">Preparing a question…</p>
  const answered = marks.filter((m) => m !== null).length
  const score = marks.filter((m) => m?.correct).length
  const finished = quiz && answered === questions.length
  const q = questions[index]
  return (
    <div className="practice">
      {quiz && (
        <div className="pr-progress" aria-label={`Question ${index + 1} of ${questions.length}`}>
          {questions.map((_, i) => (
            <span key={i} className={marks[i] === null ? (i === index ? 'now' : '') : marks[i]!.correct ? 'ok' : 'bad'} />
          ))}
          <b>
            {score}/{questions.length}
          </b>
        </div>
      )}
      <QuestionCard
        key={`${round}-${index}`}
        q={q}
        quiz={quiz}
        onDone={(correct, result) => setMarks((m) => m.map((x, i) => (i === index ? { correct, answer: result.answer?.value ?? null, unit: result.answer?.unit ?? '' } : x)))}
      />
      <div className="pr-nav">
        {!quiz && (
          <button type="button" className="btn-ghost" onClick={() => void load()}>
            New question
          </button>
        )}
        {quiz && !finished && (
          <button type="button" className="btn-ghost" disabled={marks[index] === null} onClick={() => setIndex((i) => Math.min(i + 1, questions.length - 1))}>
            Next question →
          </button>
        )}
      </div>
      {finished && (
        <div className="pr-summary">
          <p className="pr-score">
            You scored <b>{score}</b> out of {questions.length}.{' '}
            {score === questions.length ? 'Every one right.' : score >= questions.length * 0.6 ? 'Good work: look back over the ones you missed.' : 'Read the solutions, then try another set.'}
          </p>
          <ol>
            {questions.map((x, i) => (
              <li key={i} className={marks[i]?.correct ? 'ok' : 'bad'}>
                {marks[i]?.correct ? '✓' : '✗'} {x.prompt}
                {marks[i]?.answer !== null && marks[i]?.answer !== undefined && (
                  <span className="muted">
                    {' '}
                    Answer: {shown(marks[i]!.answer!)} {unitText(marks[i]!.unit)}
                  </span>
                )}
              </li>
            ))}
          </ol>
          <button type="button" className="btn-primary" onClick={() => void load()}>
            Try another quiz
          </button>
        </div>
      )}
    </div>
  )
}
