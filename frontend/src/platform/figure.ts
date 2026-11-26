// The 2D figure contract. Mirrors backend/engines/figure.py: the renderer draws it and computes no physics.

export type P2 = [number, number]
export type Role =
  | 'object'
  | 'image'
  | 'ray'
  | 'virtual'
  | 'axis'
  | 'surface'
  | 'force'
  | 'field'
  | 'equipotential'
  | 'current'
  | 'wire'
  | 'component'
  | 'particle'
  | 'trajectory'
  | 'wave'
  | 'envelope'
  | 'guide'
  | 'body'
  | 'label'

export interface LinePrim {
  kind: 'line'
  id: string
  points: P2[]
  role: Role
  style: 'solid' | 'dashed' | 'dotted'
  width: number
  label: string
  arrow: boolean
}
export interface CirclePrim {
  kind: 'circle'
  id: string
  center: P2
  r: number
  px: boolean
  role: Role
  fill: boolean
  label: string
}
export interface PolygonPrim {
  kind: 'polygon'
  id: string
  points: P2[]
  role: Role
  fill: boolean
  label: string
}
export interface TextPrim {
  kind: 'text'
  id: string
  at: P2
  text: string
  role: Role
  anchor: 'start' | 'middle' | 'end'
}
export interface ComponentPrim {
  kind: 'component'
  id: string
  type: 'resistor' | 'cell' | 'lamp' | 'ammeter' | 'voltmeter' | 'capacitor' | 'switch'
  a: P2
  b: P2
  label: string
  value: string
}
export type Primitive = LinePrim | CirclePrim | PolygonPrim | TextPrim | ComponentPrim

export interface Readout {
  id: string
  label: string
  value: number | null
  unit: string
  source: 'input' | 'result'
  note: string
}
export interface Control {
  id: string
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
}
export interface FigureCheck {
  name: string
  ok: boolean
  value: number
  tolerance: number
  detail: string
}
export interface FigureGraph {
  title: string
  x_label: string
  y_label: string
  series: { label: string; points: P2[]; style: 'solid' | 'dashed' | 'bars' }[]
}
export interface Figure {
  engine: string
  title: string
  caption: string
  axes: { x_label: string; y_label: string; x_unit: string; y_unit: string; equal: boolean; bounds: [P2, P2]; grid: boolean; show_axes: boolean }
  layers: Primitive[]
  animation: { t: number[]; frames: Record<string, P2[]>[]; loop: boolean; time_unit: string } | null
  readouts: Readout[]
  controls: Control[]
  checks: FigureCheck[]
  notes: string[]
  graphs: FigureGraph[]
}

export interface EngineInfo {
  name: string
  title: string
  description: string
  sections: string[]
  defaults: Record<string, number | string>
  sliders: { id: string; label: string; unit: string; min: number; max: number; step: number }[]
  choices: Record<string, [string, string][]>
  /** a heading for a choice parameter, when the engine gives one */
  choice_labels?: Record<string, string>
  presets: { label: string; params: Record<string, number | string> }[]
}
