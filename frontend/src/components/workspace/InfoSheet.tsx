// The information sheet above the dock: one tab at a time, one scroll area. Every number shown is an
// input or a solver result from the scene graph.

import type { Quantity, SceneGraph } from '../../scene/SceneGraph'
import { ENCODINGS } from '../../three/truth/visualTruth'
import { LiveGraph } from '../LiveGraph'
import { Tex } from '../ui/controls'
import { fmtNum } from '../ui/format'
import { Close } from '../ui/icons'
import type { SheetTab } from './Dock'

const val = (q: Quantity) => {
  if (q.status !== 'unique' && q.range) return `${fmtNum(q.range[0])} to ${fmtNum(q.range[1])} ${q.unit}`
  return `${fmtNum(q.value)}${q.unit ? ` ${q.unit}` : ''}`
}

export function InfoSheet({
  scene,
  tab,
  onClose,
  lit,
  litStep,
  now,
  onSeek,
  keyIds,
}: {
  scene: SceneGraph
  tab: SheetTab
  onClose: () => void
  lit: string | null // the result the lesson is showing
  litStep: string | null // the worked step the lesson is on
  now: number
  onSeek: (t: number) => void
  keyIds: string[] // the answers to show first
}) {
  const ed = scene.educational
  const quantities = new Map([...ed.inputs, ...ed.results].map((q) => [q.id, q]))
  const key = keyIds.map((k) => ed.results.find((q) => q.id === k)!).filter(Boolean)
  const checksOk = scene.checks.every((c) => c.ok)
  return (
    <section className="sheet" aria-label="Information">
      <button type="button" className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
        <Close />
      </button>
      <div className="sheet-scroll steps-scroll">
        {tab === 'overview' && (
          <div className="ov">
            <div className="ov-regime">
              <span className="eyebrow">What happens</span>
              <h3>{ed.regime.name}</h3>
              <p>{ed.regime.reason}.</p>
              {ed.regime.threshold && <p className="muted">It {ed.regime.threshold}.</p>}
            </div>
            <div className="ov-metrics">
              {(key.length ? key : ed.results.slice(0, 4)).map((q) => (
                <div key={q.id} className={`metric ${lit === q.id ? 'lit' : ''}`}>
                  <span className="metric-name">{q.name}</span>
                  <span className="metric-value" key={String(q.value)}>
                    <i>{q.symbol}</i> = {val(q)}
                  </span>
                </div>
              ))}
            </div>
            {ed.assumptions.length > 0 && (
              <div className="ov-assume">
                <span className="eyebrow">The model assumes</span>
                <ul>
                  {ed.assumptions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {tab === 'measurements' && (
          <div className="meas">
            {[
              ['Results from the physics engine', ed.results],
              ['Inputs', ed.inputs],
            ].map(([title, list]) => (
              <table key={title as string} className="qtable">
                <caption>{title as string}</caption>
                <tbody>
                  {(list as Quantity[]).map((q) => (
                    <tr key={q.id} className={`${q.key ? 'key' : ''} ${lit === q.id ? 'lit' : ''}`}>
                      <td className="sym">
                        <i>{q.symbol}</i>
                      </td>
                      <td>
                        {q.name}
                        {q.note && <span className="muted"> · {q.note}</span>}
                      </td>
                      <td className="num">{val(q)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        )}

        {tab === 'solution' && (
          <ol className="solution steps">
            {ed.steps.map((s, i) => (
              <li key={s.id} data-step={s.id} className={litStep === s.id ? 'lit' : undefined}>
                <span className="step-n">{i + 1}</span>
                <div>
                  <h4>{s.title}</h4>
                  <p>{s.text}</p>
                  {(s.equation_tex || s.equation) && <div className="eq">{s.equation_tex ? <Tex tex={s.equation_tex} block /> : <code>{s.equation}</code>}</div>}
                  {(s.substituted_tex || s.substituted) && (
                    <div className="eq sub">{s.substituted_tex ? <Tex tex={s.substituted_tex} block /> : <code>{s.substituted}</code>}</div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}

        {tab === 'graphs' && (
          <div className="graphs">
            {ed.graphs.map((g) => (
              <LiveGraph key={g.id} graph={g} now={now} quantities={quantities} onSeek={onSeek} />
            ))}
          </div>
        )}

        {tab === 'validation' && (
          <div className="valid">
            <p className={checksOk ? 'ok' : 'bad'}>
              {checksOk ? 'Every check passed. The solution satisfies the physics it claims to.' : 'A physics check failed. Please report this problem.'}
            </p>
            <table className="qtable">
              <thead>
                <tr>
                  <th>Check</th>
                  <th className="num">Measured error</th>
                  <th className="num">Allowed</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {scene.checks.map((c) => (
                  <tr key={c.name}>
                    <td>
                      {c.name}
                      {c.detail && <span className="muted"> · {c.detail}</span>}
                    </td>
                    <td className="num">{c.value.toExponential(1)}</td>
                    <td className="num">{c.tolerance.toExponential(0)}</td>
                    <td className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'legend' && (
          <div className="legend-tab">
            <p className="muted">Every visual element, and where it comes from. Glow and motion only point your eye; numbers come from the physics engine.</p>
            <table className="qtable">
              <tbody>
                {ENCODINGS.map((e) => (
                  <tr key={e.element}>
                    <td>
                      <b>{e.element}</b>
                    </td>
                    <td>
                      <span className={`src src-${e.sourceType}`}>{e.sourceType === 'physical_result' ? 'physics' : e.sourceType === 'input' ? 'your input' : 'visual'}</span>
                    </td>
                    <td>{e.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
