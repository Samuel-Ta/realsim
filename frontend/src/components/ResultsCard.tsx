import type { AskedFor, SimulateResponse } from '../types'

interface Props {
  sim: SimulateResponse
  askedFor: AskedFor[]
}

export default function ResultsCard({ sim, askedFor }: Props) {
  const rows: { key: AskedFor; label: string; value: string }[] = [
    { key: 'time_of_flight', label: 'Time in the air', value: `${sim.time_of_flight_s.toFixed(3)} s` },
    { key: 'range', label: 'Lands from table edge', value: `${sim.range_m.toFixed(3)} m` },
    { key: 'impact_speed', label: 'Speed at impact', value: `${sim.impact.speed_m_s.toFixed(2)} m/s` },
    { key: 'impact_angle', label: 'Impact angle below horizontal', value: `${sim.impact.angle_deg.toFixed(1)}°` },
  ]

  return (
    <section className="card">
      <h2>Prediction</h2>
      <dl className="results">
        {rows.map((r) => (
          <div key={r.key} className={askedFor.includes(r.key) ? 'asked' : undefined}>
            <dt>
              {r.label}
              {askedFor.includes(r.key) && <span className="badge badge-asked">asked</span>}
            </dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="equations">
        {sim.equations.map((eq) => (
          <code key={eq}>{eq}</code>
        ))}
      </p>
      <p className="muted small">Ideal model: no air resistance, horizontal launch, point-like ball.</p>
    </section>
  )
}
