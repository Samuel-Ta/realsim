// The experiment controls: every input of the current family, grouped, with the ghost comparison
// card when a change leaves the previous run on screen. Every change re-solves through the backend.

import type { ComparisonCard, FamilyInfo } from '../../scene/SceneGraph'
import { ParamSlider } from '../ui/controls'
import { fmtNum } from '../ui/format'

type Params = Record<string, number | string>

const withUnit = (v: number | null, unit: string) => `${fmtNum(v)}${unit ? ` ${unit}` : ''}`

export function ExperimentPanel({
  fam,
  params,
  setParams,
  card,
  onClearGhost,
}: {
  fam: FamilyInfo
  params: Params
  setParams: (update: (p: Params) => Params) => void
  card: ComparisonCard | null
  onClearGhost: () => void
}) {
  // sections in the order the family lists its fields
  const groups: { name: string; fields: FamilyInfo['fields'] }[] = []
  for (const f of fam.fields) {
    const name = f.group || 'Parameters'
    const g = groups.find((x) => x.name === name)
    if (g) g.fields.push(f)
    else groups.push({ name, fields: [f] })
  }
  const set = (id: string, val: number | string) =>
    setParams((p) => {
      const next = { ...p, [id]: val }
      // keep μk ≤ μs while changing either
      if (id === 'mu_s' && typeof val === 'number' && Number(next.mu_k) > val) next.mu_k = val
      if (id === 'mu_k' && typeof val === 'number' && Number(next.mu_s) < val) next.mu_s = val
      return next
    })
  return (
    <div className="exp">
      {groups.map((g) => (
        <fieldset key={g.name} className="exp-group">
          <legend>{g.name}</legend>
          {g.fields.map((f) =>
            f.choices.length ? (
              <div key={f.id} className="exp-choice" role="radiogroup" aria-label={f.label}>
                {f.choices.map(([val, lab]) => (
                  <button key={val} type="button" role="radio" aria-checked={params[f.id] === val} className={params[f.id] === val ? 'on' : undefined} onClick={() => set(f.id, val)}>
                    {lab}
                  </button>
                ))}
              </div>
            ) : (
              <ParamSlider key={f.id} id={f.id} label={f.label} unit={f.unit} min={f.min} max={f.max} step={f.step} value={Number(params[f.id])} onChange={(v) => set(f.id, v)} />
            ),
          )}
        </fieldset>
      ))}

      {card && (
        <div className="ghost-card" role="region" aria-label="What changed">
          <div className="ghost-head">
            <span className="ghost-swatch" aria-hidden />
            <b>What changed</b>
            <button type="button" className="link" onClick={onClearGhost}>
              clear ghost
            </button>
          </div>
          {card.inputs.map((i) => (
            <p key={i.id} className="ghost-input">
              {i.symbol}: <span className="ghost-old">{withUnit(i.from, i.unit)}</span> → <b>{withUnit(i.to, i.unit)}</b>
            </p>
          ))}
          {card.regime.from !== card.regime.to && (
            <p className="regime-change">
              <span className="ghost-old">{card.regime.from}</span> → <b>{card.regime.to}</b>
            </p>
          )}
          {card.values.length > 0 && (
            <table>
              <tbody>
                {card.values.map((v) => (
                  <tr key={v.id}>
                    <td>{v.name}</td>
                    <td className="ghost-old num">{withUnit(v.from, v.unit)}</td>
                    <td className="num">{withUnit(v.to, v.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="ghost-reason">{card.reason}</p>
          <p className="muted tiny">The amber ghost in the scene is the previous run, on the same clock.</p>
        </div>
      )}
    </div>
  )
}
