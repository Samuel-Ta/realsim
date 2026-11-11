// The bottom dock: playback (the simulation clock), the view blend (Physical · Diagram · Analytical)
// and the tabs that open the information sheet.

import { useEffect, useState } from 'react'
import type { Clock } from '../../three/clock'
import { Segmented } from '../ui/controls'
import { Pause, Play, Reset, Reverse, StepBack, StepForward } from '../ui/icons'

export type SheetTab = 'overview' | 'measurements' | 'solution' | 'graphs' | 'validation' | 'legend'

export function Dock({
  clock,
  now,
  end,
  mode,
  onMode,
  tabs,
  tab,
  onTab,
}: {
  clock: Clock
  now: number
  end: number
  mode: number
  onMode: (m: number) => void
  tabs: { id: SheetTab; label: string }[]
  tab: SheetTab | null
  onTab: (t: SheetTab | null) => void
}) {
  const [, force] = useState(0)
  useEffect(() => clock.subscribe(() => force((n) => n + 1)), [clock])
  const pct = end > 0 ? (now / end) * 100 : 0
  const named = mode < 0.5 ? 0 : mode < 1.5 ? 1 : 2
  return (
    <div className="dock" role="group" aria-label="Simulation controls">
      <div className="dock-row">
        {end > 0 ? (
          <div className="transport">
            <button type="button" className="icon-btn" onClick={() => clock.seek(0)} aria-label="Back to the start" title="Back to the start">
              <Reset />
            </button>
            <button type="button" className="icon-btn" onClick={() => clock.step(-1 / 60)} aria-label="Step back" title="Step back one frame">
              <StepBack />
            </button>
            <button type="button" className="play-btn" onClick={() => (clock.playing ? clock.pause() : clock.play())} aria-label={clock.playing ? 'Pause' : 'Play'}>
              {clock.playing ? <Pause size={20} /> : <Play size={20} />}
            </button>
            <button type="button" className="icon-btn" onClick={() => clock.step(1 / 60)} aria-label="Step forward" title="Step forward one frame">
              <StepForward />
            </button>
            <button type="button" className={`icon-btn ${clock.direction < 0 ? 'on' : ''}`} onClick={() => clock.reverse()} aria-label="Play in reverse" aria-pressed={clock.direction < 0} title="Play in reverse">
              <Reverse />
            </button>
          </div>
        ) : (
          <span className="dock-static">Static problem: nothing moves</span>
        )}
        {end > 0 && (
          <div className="timeline">
            <input
              className="range time-range"
              type="range"
              min={0}
              max={end}
              step={0.001}
              value={now}
              aria-label="Time"
              style={{ ['--p' as string]: `${pct}%` }}
              onChange={(e) => clock.seek(Number(e.target.value))}
            />
            <span className="time">
              <b>{now.toFixed(2)}</b> / {end.toFixed(2)} s
            </span>
          </div>
        )}
        {end > 0 && (
          <Segmented
            label="Playback speed"
            className="speed"
            value={clock.speed}
            onChange={(s) => clock.setSpeed(s)}
            options={[0.25, 0.5, 1, 2].map((s) => ({ value: s, label: `${s}×` }))}
          />
        )}
        <Segmented
          label="View"
          className="modes"
          value={named}
          onChange={(m) => onMode(m)}
          options={[
            { value: 0, label: 'Physical', title: 'Realistic materials and motion' },
            { value: 1, label: 'Diagram', title: 'Free-body diagram: every force, bodies see-through' },
            { value: 2, label: 'Analytical', title: 'Equations anchored in the scene' },
          ]}
        />
      </div>
      <nav className="dock-tabs" aria-label="Information">
        {tabs.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? 'on' : undefined} aria-pressed={tab === t.id} onClick={() => onTab(tab === t.id ? null : t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
