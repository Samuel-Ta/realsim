import type { CompareResponse, ComparisonRow, Trial } from '../types'
import { decimalsFor, signed, withSigma } from '../format'
import './Compare.css'

// Step 3: the prediction and the measurement side by side. Every number here
// comes from the backend's deterministic comparison; nothing is computed by AI.

interface Props {
  trials: Trial[]
  comparison: CompareResponse | null
  error: string | null
  predictionReady: boolean
  onRemoveTrial: (videoId: string) => void
}

const VERDICT_LABEL = { agrees: 'agrees', marginal: 'marginal', differs: 'differs' }
const CHECK_ICON = { ok: '✓', flag: '!', info: 'i' }

export default function CompareCard({ trials, comparison, error, predictionReady, onRemoveTrial }: Props) {
  const g = comparison?.rows.find((r) => r.id === 'g')
  const v0 = comparison?.rows.find((r) => r.id.startsWith('v0'))

  return (
    <section className="card compare-card">
      <h2>3. Compare</h2>
      {trials.length === 0 ? (
        <p className="muted small">Track a video in step 2. Each tracked throw becomes a trial; 3 or more give a real spread.</p>
      ) : (
        <>
          <ul className="trials">
            {trials.map((t) => (
              <li key={t.videoId} className={t.m.fit ? undefined : 'no-fit'}>
                <strong>Trial {t.n}</strong>
                {t.m.fit ? (
                  <span>
                    g = {withSigma(t.m.fit.g.value, t.m.fit.g.sigma)} m/s², v₀ = {withSigma(t.m.fit.v0.value, t.m.fit.v0.sigma)}{' '}
                    m/s
                  </span>
                ) : (
                  <span className="error">not fitted: {t.m.fit_error}</span>
                )}
                <button type="button" className="link" onClick={() => onRemoveTrial(t.videoId)} aria-label={`Remove trial ${t.n}`}>
                  remove
                </button>
              </li>
            ))}
          </ul>
          {!predictionReady && <p className="warn small">Fix the prediction's parameters to compare.</p>}
          {error && <p className="error small">{error}</p>}
        </>
      )}

      {comparison && g && v0 && (
        <>
          <dl className="results headline">
            <div>
              <dt>
                Measured g <span className="badge badge-measured">measured</span>
              </dt>
              <dd>
                {withSigma(g.measured.value, g.measured.sigma)} <small>m/s²</small>
              </dd>
            </div>
            <div>
              <dt>
                Measured launch speed <span className="badge badge-measured">measured</span>
              </dt>
              <dd>
                {withSigma(v0.measured.value, v0.measured.sigma)} <small>m/s</small>
              </dd>
            </div>
          </dl>
          <p className="small muted">{g.measured.note}</p>

          <div className="table-scroll">
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Quantity</th>
                  <th>Predicted</th>
                  <th>Measured</th>
                  <th>Difference</th>
                  <th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((r) => (
                  <Row key={r.id} r={r} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">
            "Agrees" means the difference is under 2× the combined uncertainty (σ). Uncertainties combine the fit, the ruler
            calibration and the marked points; see the budget below.
          </p>

          <h3>Checks on the measurement</h3>
          <ul className="checks">
            {comparison.checks.map((c) => (
              <li key={c.id} className={`check-${c.status}`}>
                <span className="check-icon" aria-label={c.status}>
                  {CHECK_ICON[c.status]}
                </span>
                <div>
                  <strong>{c.title}.</strong> {c.detail}
                </div>
              </li>
            ))}
          </ul>

          <details className="small">
            <summary>Uncertainty budget for g (per trial)</summary>
            <table className="budget">
              <tbody>
                {trials
                  .filter((t) => t.m.fit)
                  .map((t) => (
                    <tr key={t.videoId}>
                      <td>Trial {t.n}</td>
                      {Object.entries(t.m.fit!.g.budget).map(([k, v]) => (
                        <td key={k}>
                          {k} ±{v.toFixed(3)}
                        </td>
                      ))}
                      <td>
                        <strong>total ±{t.m.fit!.g.sigma.toFixed(3)} m/s²</strong>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  )
}

function Row({ r }: { r: ComparisonRow }) {
  const d = decimalsFor(r.measured.sigma)
  return (
    <tr>
      <th scope="row">
        {r.quantity}
        {r.uses_measured_inputs && <span className="badge badge-measured">uses measured inputs</span>}
      </th>
      <td>
        <span className="num">
          {r.predicted_sigma > 0 ? withSigma(r.predicted, r.predicted_sigma) : r.predicted.toFixed(d)} {r.unit}
        </span>
        <small>{r.predicted_basis}</small>
      </td>
      <td className="num">
        {withSigma(r.measured.value, r.measured.sigma)} {r.unit}
      </td>
      <td className="num">
        {signed(r.difference, d)}
        {r.relative !== null && <small> ({signed(100 * r.relative, 1)}%)</small>}
      </td>
      <td>
        <span className={`verdict verdict-${r.verdict}`}>
          {VERDICT_LABEL[r.verdict]} <small>{Math.abs(r.z).toFixed(1)}σ</small>
        </span>
      </td>
    </tr>
  )
}
