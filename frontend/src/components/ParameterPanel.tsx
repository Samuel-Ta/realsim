import type { ParsedProblem, Quantity } from '../types'

export type Field = 'h' | 'v0' | 'g'
export type Provenance = 'default' | 'problem' | 'ramp' | 'assumed' | 'missing' | 'edited'
export type Values = Record<Field, string>

const FIELDS: { key: Field; label: string; symbol: string; unit: string; step: string }[] = [
  { key: 'h', label: 'Table height', symbol: 'h', unit: 'm', step: '0.01' },
  { key: 'v0', label: 'Launch speed', symbol: 'v₀', unit: 'm/s', step: '0.05' },
  { key: 'g', label: 'Gravity', symbol: 'g', unit: 'm/s²', step: '0.01' },
]

const BADGE: Record<Provenance, string> = {
  default: 'example',
  problem: 'from problem',
  ramp: 'from ramp',
  assumed: 'assumed',
  missing: 'not given',
  edited: 'edited',
}

interface Props {
  values: Values
  provenance: Record<Field, Provenance>
  errors: Partial<Record<Field, string>>
  parsed: ParsedProblem | null
  onChange: (field: Field, value: string) => void
}

const q = (x: Quantity | null) => (x ? `${x.value} ${x.unit}` : null)
const f3 = (v: number) => v.toFixed(3)

export default function ParameterPanel({ values, provenance, errors, parsed, onChange }: Props) {
  const stated: Record<Field, string | null> = {
    h: q(parsed?.spec.table_height ?? null),
    v0: q(parsed?.spec.launch_speed ?? null),
    g: q(parsed?.spec.g ?? null),
  }

  return (
    <section className="card">
      <h2>Parameters</h2>
      <p className="muted small">SI units. Edit any value to update the prediction.</p>
      <div className="params">
        {FIELDS.map(({ key, label, symbol, unit, step }) => (
          <div key={key} className="param">
            <label htmlFor={`p-${key}`}>
              {label} <i>{symbol}</i>
            </label>
            <div className="input-unit">
              <input
                id={`p-${key}`}
                type="number"
                inputMode="decimal"
                step={step}
                value={values[key]}
                aria-invalid={!!errors[key]}
                onChange={(e) => onChange(key, e.target.value)}
              />
              <span>{unit}</span>
            </div>
            <div className="param-meta">
              <span className={`badge badge-${provenance[key]}`}>{BADGE[provenance[key]]}</span>
              {stated[key] && provenance[key] === 'problem' && <span className="muted small">stated as {stated[key]}</span>}
              {errors[key] && <span className="error small">{errors[key]}</span>}
            </div>
          </div>
        ))}
      </div>

      {parsed && <RampNote parsed={parsed} />}

      {parsed?.spec.scenario === 'unsupported' && (
        <p className="warn">
          RealSim v1 only models a ball leaving a table horizontally.{' '}
          {parsed.spec.unsupported_reason}
        </p>
      )}
      {parsed && parsed.spec.missing.length > 0 && (
        <p className="warn small">
          <b>Not in the problem:</b> {parsed.spec.missing.join(', ')}. Enter a value above.
        </p>
      )}
      {parsed && (parsed.spec.assumptions.length > 0 || parsed.g_assumed) && (
        <p className="muted small">
          <b>Assumptions:</b>{' '}
          {[...parsed.spec.assumptions, ...(parsed.g_assumed ? ['g = 9.81 m/s² (not stated)'] : [])].join('; ')}
        </p>
      )}
    </section>
  )
}

function RampNote({ parsed }: { parsed: ParsedProblem }) {
  const h = parsed.ramp_height_m
  if (h === null || parsed.launch_speed_source === 'given' || parsed.launch_speed_source === 'missing') return null
  const ramp = `${q(parsed.spec.ramp_height)} ramp`

  if (parsed.ramp_speeds) {
    const { rolling_sphere_m_s: roll, sliding_m_s: slide } = parsed.ramp_speeds
    return (
      <div className="ramp-note">
        <p>
          <b>v₀ from the {ramp}.</b> The problem doesn't say whether the object rolls or slides, and that changes the answer:
        </p>
        <table>
          <tbody>
            <tr className="used">
              <td>Rolling solid sphere, v₀ = √(10/7·g·h)</td>
              <td>{f3(roll)} m/s</td>
              <td>plotted</td>
            </tr>
            <tr>
              <td>Sliding, no friction, v₀ = √(2·g·h)</td>
              <td>{f3(slide)} m/s</td>
              <td>rolling is {(100 * (1 - roll / slide)).toFixed(1)}% slower</td>
            </tr>
          </tbody>
        </table>
      </div>
    )
  }
  const rolling = parsed.launch_speed_source === 'ramp_rolling_sphere'
  return (
    <div className="ramp-note">
      <p>
        <b>v₀ from the {ramp}</b>, treating the object as{' '}
        {rolling ? 'a solid sphere rolling without slipping: v₀ = √(10/7·g·h)' : 'sliding without friction: v₀ = √(2·g·h)'}.
      </p>
    </div>
  )
}
