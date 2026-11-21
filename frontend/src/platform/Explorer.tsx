// The curriculum explorer: every branch, chapter and section of physics, with what RealSim can really
// do for each. Statuses come from the backend, which computes them from the code and its tests.

import { useEffect, useMemo, useState } from 'react'
import { getCurriculum, getEngines, getSection, solveFormulas } from '../api'
import type { EngineInfo } from './figure'
import { Practice } from './Practice'
import { Segmented, Tex } from '../components/ui/controls'
import { fmtNum } from '../components/ui/format'
import { Close, Spark } from '../components/ui/icons'
import type { BranchSummary, Capability, Counts, CurriculumResponse, FormulaSolution, SectionDetail, SectionSummary, Status } from './types'
import { TUTOR } from '../tutor'
import './Explorer.css'

const STATUS_ORDER: Status[] = ['fully integrated', 'validated', 'tested', 'implemented', 'in development', 'planned']
const CAP_LABEL: Record<Capability, string> = {
  curriculum: 'Curriculum',
  concepts: 'Concept explanations',
  equations: 'Equations',
  recognition: 'Question recognition',
  solver: 'Deterministic solver',
  validation: 'Validation',
  visualization: 'Interactive simulation',
  worked_solutions: 'Worked solutions',
  practice: 'Practice questions',
}
const LEVELS = [
  { value: 'all', label: 'All levels' },
  { value: 'school', label: 'School' },
  { value: 'undergraduate', label: 'University' },
  { value: 'advanced', label: 'Advanced' },
] as const
type LevelFilter = (typeof LEVELS)[number]['value']

const slug = (s: Status) => s.replace(' ', '-')

function StatusBar({ counts }: { counts: Counts }) {
  return (
    <div className="statusbar" role="img" aria-label={STATUS_ORDER.map((s) => `${counts[s]} ${s}`).join(', ')}>
      {STATUS_ORDER.map((s) =>
        counts[s] ? <span key={s} className={`st-${slug(s)}`} style={{ flexGrow: counts[s] }} title={`${counts[s]} ${s}`} /> : null,
      )}
    </div>
  )
}

function Badge({ status }: { status: Status }) {
  return <span className={`badge st-${slug(status)}`}>{status}</span>
}

function CapDots({ caps }: { caps: Record<Capability, Status> }) {
  return (
    <span className="capdots" aria-label="Capabilities">
      {(Object.keys(CAP_LABEL) as Capability[]).map((c) => (
        <span key={c} className={`dot st-${slug(caps[c])}`} title={`${CAP_LABEL[c]}: ${caps[c]}`} />
      ))}
    </span>
  )
}

export function Explorer({
  onClose,
  onAsk,
  onOpenFamily,
  initialSection,
  initialGroup,
}: {
  onClose: () => void
  onAsk: (text: string) => void
  onOpenFamily: (family: string) => void
  initialSection?: string | null
  initialGroup?: string | null
}) {
  const [data, setData] = useState<CurriculumResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [group, setGroup] = useState(initialGroup ?? 'all')
  const [level, setLevel] = useState<LevelFilter>('all')
  const [query, setQuery] = useState('')
  const [branchId, setBranchId] = useState<string | null>(initialSection ? initialSection.split('.')[0] : null)
  const [sectionId, setSectionId] = useState<string | null>(initialSection ?? null)
  const [engines, setEngines] = useState<EngineInfo[]>([])
  const [quiz, setQuiz] = useState<{ id: string; title: string } | null>(null)

  useEffect(() => {
    getCurriculum()
      .then(setData)
      .catch((e: Error) => setError(e.message))
    getEngines()
      .then(setEngines)
      .catch(() => setEngines([]))
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (sectionId) setSectionId(null)
      else if (branchId) setBranchId(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sectionId, branchId, onClose])

  const groups = useMemo(() => (data ? [...new Set(data.branches.map((b) => b.group))] : []), [data])
  const matches = (s: SectionSummary) =>
    (level === 'all' || s.level === level) && (!query.trim() || `${s.title} ${s.concepts.join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()))
  const branch = data?.branches.find((b) => b.id === branchId) ?? null

  return (
    <div className={`explorer ${sectionId || quiz ? 'has-panel' : ''}`} role="dialog" aria-label="Physics curriculum">
      <header className="ex-top">
        <button type="button" className="ex-home" onClick={() => (setBranchId(null), setSectionId(null))}>
          <span className="brand-mark" aria-hidden />
          <span>
            Physics <b>curriculum</b>
          </span>
        </button>
        {branch && (
          <span className="crumbs">
            <i>/</i> <em>{branch.title}</em>
          </span>
        )}
        <input className="ex-search" placeholder="Search topics and concepts…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the curriculum" />
        <button type="button" className="icon-btn" aria-label="Back to the lab" title="Back to the lab (Esc)" onClick={onClose}>
          <Close />
        </button>
      </header>

      {error && <p className="error ex-pad">{error}</p>}
      {!data && !error && (
        <div className="ws-loading">
          <span className="orb" />
          Checking every formula…
        </div>
      )}

      {data && !branch && (
        <div className="ex-scroll">
          <section className="ex-hero">
            <div>
              <span className="eyebrow">What RealSim can do, computed from its code and tests</span>
              <h1>
                {data.summary.counts.solvable} of {data.summary.sections} sections solvable
              </h1>
              <p className="muted">
                {data.summary.branches} branches · {data.summary.chapters} chapters · {data.summary.formulas_verified}/{data.summary.formulas} formulas verified (dimensions and known answers)
              </p>
            </div>
            <div className="ex-legend">
              <StatusBar counts={data.summary.counts} />
              <ul>
                {STATUS_ORDER.map((s) => (
                  <li key={s}>
                    <span className={`sw st-${slug(s)}`} /> {s} <b>{data.summary.counts[s]}</b>
                  </li>
                ))}
              </ul>
              <p className="tiny muted">“Fully integrated” means all of it works for that section: explanation, equations, solver, simulation, worked solutions and practice.</p>
            </div>
          </section>
          <section className="ex-sims" aria-label="Interactive simulations">
            <span className="eyebrow">Interactive simulations</span>
            <div className="ex-sim-row">
              {[
                { id: 'incline', title: 'Incline lab (3D)', description: 'A block or ball on a slope: friction, sliding, rolling.' },
                { id: 'falling', title: 'Falling objects (3D)', description: 'Vacuum against air: does heavier fall faster?' },
                ...engines.map((e) => ({ id: `engine:${e.name}`, title: e.title, description: e.description })),
              ].map((s) => (
                <button key={s.id} type="button" className="ex-sim" onClick={() => onOpenFamily(s.id)}>
                  <b>{s.title}</b>
                  <span>{s.description}</span>
                </button>
              ))}
            </div>
          </section>
          <div className="ex-filters">
            <div className="chips" role="radiogroup" aria-label="Area">
              {['all', ...groups].map((g) => (
                <button key={g} type="button" role="radio" aria-checked={group === g} className={group === g ? 'on' : undefined} onClick={() => setGroup(g)}>
                  {g === 'all' ? 'All areas' : g}
                </button>
              ))}
            </div>
            <Segmented label="Level" value={level} onChange={(v) => setLevel(v as LevelFilter)} options={LEVELS.map((l) => ({ value: l.value, label: l.label }))} />
          </div>
          {(group === 'all' ? groups : [group]).map((g) => {
            const bs = data.branches.filter((b) => b.group === g && b.chapters.some((c) => c.sections.some(matches)))
            if (!bs.length) return null
            return (
              <section key={g} className="ex-group">
                <h2>{g}</h2>
                <div className="ex-grid">
                  {bs.map((b) => (
                    <BranchCard key={b.id} b={b} matches={matches} onOpen={() => setBranchId(b.id)} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {data && branch && (
        <div className="ex-scroll">
          <section className="ex-branch-head">
            <h1>{branch.title}</h1>
            <p className="muted">{branch.description}</p>
            <StatusBar counts={branch.counts} />
          </section>
          {branch.chapters.map((c) => {
            const secs = c.sections.filter(matches)
            if (!secs.length) return null
            return (
              <section key={c.id} className="ex-chapter">
                <h2>
                  {c.title} <span className="muted small">{c.counts.solvable}/{c.counts.total} solvable</span>
                  {c.sections.some((x) => x.capabilities.practice !== 'planned') && (
                    <button type="button" className="quiz-btn" onClick={() => (setSectionId(null), setQuiz({ id: c.id, title: c.title }))}>
                      Chapter quiz
                    </button>
                  )}
                </h2>
                <ul className="ex-sections">
                  {secs.map((s) => (
                    <li key={s.id}>
                      <button type="button" className={sectionId === s.id ? 'on' : undefined} onClick={() => setSectionId(s.id)}>
                        <span className="sec-title">{s.title}</span>
                        <span className={`lvl lvl-${s.level}`}>{s.level === 'undergraduate' ? 'university' : s.level}</span>
                        <CapDots caps={s.capabilities} />
                        <Badge status={s.status} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      {sectionId && <SectionPanel id={sectionId} onClose={() => setSectionId(null)} onAsk={onAsk} onOpenFamily={onOpenFamily} />}
      {quiz && !sectionId && (
        <aside className="ex-panel" aria-label="Chapter quiz">
          <header>
            <div>
              <span className="eyebrow">Chapter quiz · 5 questions · one attempt each</span>
              <h2>{quiz.title}</h2>
            </div>
            <button type="button" className="icon-btn" aria-label="Close the quiz" onClick={() => setQuiz(null)}>
              <Close />
            </button>
          </header>
          <div className="ex-panel-body">
            <Practice key={quiz.id} topic={quiz.id} quiz count={5} />
          </div>
        </aside>
      )}
    </div>
  )
}

function BranchCard({ b, matches, onOpen }: { b: BranchSummary; matches: (s: SectionSummary) => boolean; onOpen: () => void }) {
  const n = b.chapters.reduce((k, c) => k + c.sections.filter(matches).length, 0)
  return (
    <button type="button" className="ex-card" onClick={onOpen}>
      <span className="ex-card-title">{b.title}</span>
      <span className="ex-card-desc">{b.description}</span>
      <StatusBar counts={b.counts} />
      <span className="ex-card-meta">
        {b.chapters.length} chapters · {n} sections · <b>{b.counts.solvable}</b> solvable
      </span>
    </button>
  )
}

type Tab = 'learn' | 'formulas' | 'calculator' | 'simulation' | 'ask' | 'practice'

function SectionPanel({ id, onClose, onAsk, onOpenFamily }: { id: string; onClose: () => void; onAsk: (text: string) => void; onOpenFamily: (family: string) => void }) {
  const [sec, setSec] = useState<SectionDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('learn')
  const [question, setQuestion] = useState('')
  useEffect(() => {
    let live = true
    getSection(id)
      .then((s) => live && (setSec(s), setTab(s.formulas.length ? 'formulas' : 'learn')))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [id])
  const tabs: { value: Tab; label: string }[] = [
    { value: 'learn', label: 'Learn' },
    { value: 'formulas', label: 'Formulas' },
    { value: 'calculator', label: 'Solve' },
    { value: 'simulation', label: 'Simulate' },
    { value: 'ask', label: 'Ask' },
    { value: 'practice', label: 'Practice' },
  ]
  return (
    <aside className="ex-panel" aria-label="Section">
      <header>
        <div>
          <span className="eyebrow">
            {sec ? `${sec.branch.title} · ${sec.chapter.title}` : '…'}
          </span>
          <h2>{sec?.title ?? 'Loading…'}</h2>
          {sec && (
            <p className="ex-panel-status">
              <Badge status={sec.status} /> <CapDots caps={sec.capabilities} />
            </p>
          )}
        </div>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <Close />
        </button>
      </header>
      {error && <p className="error">{error}</p>}
      {sec && (
        <>
          <Segmented label="Section view" className="ex-tabs" value={tab} onChange={(v) => setTab(v as Tab)} options={tabs} />
          <div className="ex-panel-body">
            {tab === 'learn' && (
              <div className="learn">
                {sec.explanation ? (
                  <>
                    <div className="learn-block idea">
                      <span className="eyebrow">The idea</span>
                      <p>{sec.explanation.idea}</p>
                    </div>
                    <div className="learn-block watch">
                      <span className="eyebrow">Watch out</span>
                      <p>{sec.explanation.watch}</p>
                    </div>
                    <div className="learn-block example">
                      <span className="eyebrow">For example</span>
                      <p>{sec.explanation.example}</p>
                    </div>
                  </>
                ) : (
                  <p className="muted">No written explanation for this section yet. Ask {TUTOR.name} on the Ask tab in the meantime.</p>
                )}
                <span className="eyebrow">Key ideas in this section</span>
                <ul className="concepts">
                  {sec.concepts.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                {sec.sim_idea && !sec.families.length && (
                  <p className="muted small">
                    <b>Planned simulation:</b> {sec.sim_idea}
                  </p>
                )}
                <table className="caps-table">
                  <tbody>
                    {(Object.keys(CAP_LABEL) as Capability[]).map((c) => (
                      <tr key={c}>
                        <td>{CAP_LABEL[c]}</td>
                        <td>
                          <Badge status={sec.capabilities[c]} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {tab === 'formulas' &&
              (sec.formulas.length ? (
                <ul className="formula-list">
                  {sec.formulas.map((f) => (
                    <li key={f.id}>
                      <div className="f-head">
                        <b>{f.title}</b> <span className={`kind kind-${f.kind}`}>{f.kind}</span> {f.verified ? <span className="ok tiny">✓ verified</span> : <span className="bad tiny">✗ failing</span>}
                      </div>
                      <div className="eq">
                        <Tex tex={f.tex} block />
                      </div>
                      <table className="vars">
                        <tbody>
                          {f.variables.map((v) => (
                            <tr key={v.symbol}>
                              <td className="sym">
                                <Tex tex={v.tex} />
                              </td>
                              <td>{v.name}</td>
                              <td className="unit">{v.unit === '1' ? '—' : v.unit}</td>
                            </tr>
                          ))}
                          {f.constants.map((c) => (
                            <tr key={c.symbol} className="const">
                              <td className="sym">
                                <Tex tex={c.tex} />
                              </td>
                              <td>{c.name}</td>
                              <td className="unit">{c.value.toPrecision(5)} {c.unit}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {(f.assumptions.length > 0 || f.validity.length > 0) && (
                        <p className="tiny muted">
                          {[...f.assumptions, ...f.validity.map((v) => `valid when ${v}`)].join(' · ')}
                        </p>
                      )}
                      <p className="tiny muted">
                        Known-answer test{f.examples.length > 1 ? 's' : ''}:{' '}
                        {f.examples
                          .map((e) => `${Object.entries(e.given).map(([q, [v, u]]) => `${q.replaceAll('_', ' ')} ${v} ${u === '1' ? '' : u}`).join(', ')} → ${e.find.replaceAll('_', ' ')} = ${e.expect[0]} ${e.expect[1] === '1' ? '' : e.expect[1]}`)
                          .join('; ')}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No equations for this section yet. Its status is honestly “{sec.status}”.</p>
              ))}
            {tab === 'calculator' && <Calculator sec={sec} />}
            {tab === 'simulation' &&
              (sec.families.length ? (
                <div>
                  <p>This section has an interactive simulation.</p>
                  {sec.families.map((f) => (
                    <button key={f} type="button" className="btn-primary" onClick={() => onOpenFamily(f)}>
                      Open the {f === 'video' ? 'video comparison' : f.startsWith('engine:') ? `${f.slice(7)} simulation` : `${f} lab (3D)`}
                    </button>
                  ))}
                </div>
              ) : (
                <div>
                  <p className="muted">No interactive simulation for this section yet.</p>
                  {sec.sim_idea && <p className="small">Planned: {sec.sim_idea}.</p>}
                </div>
              ))}
            {tab === 'ask' && (
              <form
                className="ex-ask"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (question.trim()) onAsk(question.trim())
                }}
              >
                <p className="small muted">Ask a question or paste a problem about {sec.title.toLowerCase()}. It opens in the lab.</p>
                <textarea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={`e.g. a problem about ${sec.concepts[0] ?? sec.title}`} />
                <button type="submit" className="btn-primary" disabled={!question.trim()}>
                  <Spark size={14} /> Ask {TUTOR.name}
                </button>
              </form>
            )}
            {tab === 'practice' && <Practice key={sec.id} topic={sec.id} />}
          </div>
        </>
      )}
    </aside>
  )
}

/** Solve with this section's equations: choose what to find, give what you know. */
function Calculator({ sec }: { sec: SectionDetail }) {
  const quantities = useMemo(() => {
    const m = new Map<string, { id: string; name: string; tex: string; unit: string }>()
    for (const f of sec.formulas) for (const v of f.variables) if (!m.has(v.quantity)) m.set(v.quantity, { id: v.quantity, name: v.name, tex: v.tex, unit: v.unit })
    return [...m.values()]
  }, [sec])
  const [target, setTarget] = useState(quantities[0]?.id ?? '')
  const [values, setValues] = useState<Record<string, { value: string; unit: string }>>({})
  const [result, setResult] = useState<FormulaSolution | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!quantities.length) return <p className="muted">No equations to solve with yet.</p>
  const solve = async () => {
    setError(null)
    try {
      const givens = Object.entries(values)
        .filter(([q, v]) => q !== target && v.value.trim() !== '')
        .map(([q, v]) => ({ quantity: q, value: Number(v.value), unit: v.unit.trim() || (quantities.find((x) => x.id === q)?.unit ?? '1') }))
      setResult(await solveFormulas(sec.id, givens, target))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <div className="calc">
      <label className="find">
        <span>Find</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          {quantities.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name}
            </option>
          ))}
        </select>
      </label>
      <table className="reading">
        <tbody>
          {quantities
            .filter((q) => q.id !== target)
            .map((q) => (
              <tr key={q.id}>
                <td className="sym">
                  <Tex tex={q.tex} />
                </td>
                <td className="q-name">{q.name}</td>
                <td>
                  <input
                    className="num-in"
                    inputMode="decimal"
                    aria-label={q.name}
                    value={values[q.id]?.value ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [q.id]: { value: e.target.value, unit: v[q.id]?.unit ?? (q.unit === '1' ? '' : q.unit) } }))}
                  />
                </td>
                <td>
                  <input
                    className="unit-in"
                    aria-label={`${q.name} unit`}
                    value={values[q.id]?.unit ?? (q.unit === '1' ? '' : q.unit)}
                    onChange={(e) => setValues((v) => ({ ...v, [q.id]: { value: v[q.id]?.value ?? '', unit: e.target.value } }))}
                  />
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <p className="tiny muted">Leave a value empty if you don't know it. g = 9.81 m/s² unless you give it.</p>
      <button type="button" className="btn-primary" onClick={() => void solve()}>
        <Spark size={14} /> Solve
      </button>
      {error && <p className="error tiny">{error}</p>}
      {result && (
        <div className="calc-result">
          {result.value !== null ? (
            <p className="answer-value small-answer">
              <Tex tex={result.target_tex} /> = <b>{fmtNum(result.value, 4)}</b> {result.unit === '1' ? '' : result.unit}
            </p>
          ) : (
            <p className="muted">{result.message}</p>
          )}
          {result.steps.map((st, i) => (
            <div key={i} className="eq sub">
              <Tex tex={st.substituted_tex} block />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
