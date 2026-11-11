// The workspace's own controls: custom sliders with a numeric field, segmented selectors,
// floating panels and TeX. Presentation only; values come in and go out through props.

import katex from 'katex'
import { useMemo, useState, type ReactNode } from 'react'
import { fmtNum } from './format'
import { Collapse, Expand } from './icons'

/** TeX written by the backend's code (never user text), typeset by KaTeX. */
export function Tex({ tex, block = false, className }: { tex: string; block?: boolean; className?: string }) {
  const html = useMemo(() => (tex ? katex.renderToString(tex, { throwOnError: false, displayMode: block }) : ''), [tex, block])
  if (!html) return null
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />
}

/**
 * A slider with a filled track and a compact number field. Typing a value beyond the slider's range
 * is allowed (the solver validates); the track just stays pinned at its end.
 */
export function ParamSlider({
  id,
  label,
  unit,
  min,
  max,
  step,
  value,
  onChange,
}: {
  id: string
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
  onChange: (v: number) => void
}) {
  // while typing, the field holds the student's text; otherwise it shows the current value
  const [text, setText] = useState<string | null>(null)
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))
  const commit = () => {
    const v = Number(text)
    if (text !== null && text.trim() !== '' && Number.isFinite(v)) onChange(v)
    setText(null)
  }
  return (
    <div className="pslider">
      <div className="pslider-head">
        <label htmlFor={`p-${id}`}>{label}</label>
        <span className="pslider-value">
          <input
            aria-label={`${label} value`}
            inputMode="decimal"
            value={text ?? fmtNum(value, 4)}
            onFocus={() => setText(fmtNum(value, 4))}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') {
                setText(null)
                ;(e.target as HTMLInputElement).blur()
              }
            }}
          />
          {unit && <span className="unit">{unit}</span>}
        </span>
      </div>
      <input
        id={`p-${id}`}
        className="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        aria-label={label}
        style={{ ['--p' as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  )
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  className = '',
}: {
  options: { value: T; label: ReactNode; title?: string }[]
  value: T
  onChange: (v: T) => void
  label: string
  className?: string
}) {
  const i = Math.max(0, options.findIndex((o) => o.value === value))
  return (
    <div className={`seg ${className}`} role="radiogroup" aria-label={label} style={{ ['--n' as string]: options.length, ['--i' as string]: i }}>
      <span className="seg-thumb" aria-hidden />
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} title={o.title} className={o.value === value ? 'on' : undefined} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A floating glass panel with a header and a collapse toggle. */
export function FloatPanel({
  title,
  icon,
  open,
  onToggle,
  side,
  actions,
  children,
  className = '',
}: {
  title: ReactNode
  icon?: ReactNode
  open: boolean
  onToggle: () => void
  side: 'left' | 'right'
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`fpanel fpanel-${side} ${open ? 'open' : 'closed'} ${className}`} aria-label={typeof title === 'string' ? title : undefined}>
      <header className="fpanel-head">
        <span className="fpanel-title">
          {icon}
          {title}
        </span>
        <span className="fpanel-actions">
          {actions}
          <button type="button" className="icon-btn" onClick={onToggle} aria-expanded={open} aria-label={open ? 'Collapse panel' : 'Expand panel'}>
            {open ? <Collapse /> : <Expand />}
          </button>
        </span>
      </header>
      <div className="fpanel-body" hidden={!open}>
        {children}
      </div>
    </section>
  )
}
