import { useState } from 'react'

const EXAMPLES = [
  'A marble rolls off the edge of an 80 cm high table at 1.5 m/s. How far from the table does it land, and how long is it in the air?',
  'A ball rolls down a ramp with a vertical drop of 10 cm, then rolls off a table 0.9 m high. Where does it hit the floor?',
  'A small block slides down a frictionless ramp 10 cm high and leaves a 75 cm tall table horizontally. Find its speed when it hits the floor.',
]

interface Props {
  onSubmit: (text: string) => void
  busy: boolean
  disabledReason: string | null
}

export default function ProblemInput({ onSubmit, busy, disabledReason }: Props) {
  const [text, setText] = useState(EXAMPLES[0])
  const disabled = busy || !!disabledReason || !text.trim()

  return (
    <section className="card">
      <h2>1. Predict</h2>
      <label htmlFor="problem" className="sr-only">
        Physics problem
      </label>
      <textarea
        id="problem"
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Type a problem about a ball leaving a table…"
      />
      <div className="examples">
        <span>Examples:</span>
        {EXAMPLES.map((ex, i) => (
          <button key={i} type="button" className="chip" onClick={() => setText(ex)}>
            {['Off a table', 'Rolling down a ramp', 'Sliding down a ramp'][i]}
          </button>
        ))}
      </div>
      <div className="row">
        <button type="button" className="primary" disabled={disabled} onClick={() => onSubmit(text.trim())}>
          {busy ? 'Reading problem…' : 'Read problem'}
        </button>
        {busy && <span className="muted small">The local model can take up to ~30 s.</span>}
        {disabledReason && <span className="muted">{disabledReason}</span>}
      </div>
    </section>
  )
}
