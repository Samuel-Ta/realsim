// The scene graph: the contract between the physics, visualization and teaching engines.
// Mirrors backend/simulation/scene.py (schema_version "1.4"). The renderer only reads it:
// every physical value comes from here, never from the renderer or the lesson.

export const SCHEMA_VERSION = '1.4'

export type Vec3 = [number, number, number]
export type Quat4 = [number, number, number, number] // w, x, y, z

export type ObjectType =
  | 'block'
  | 'ball'
  | 'incline'
  | 'ground'
  | 'table'
  | 'cable'
  | 'anchor'
  | 'ring'
  | 'beam'
  | 'pin'
  | 'roller'
  | 'pulley'
  | 'rope'
  | 'pivot'
  | 'spring'
  | 'weight'
  | 'tube' // a vacuum tube (glass chamber)
export type ForceKind = 'gravity' | 'normal' | 'friction' | 'tension' | 'applied' | 'reaction' | 'spring'
export type ForceStatus = 'unique' | 'bounded' | 'indeterminate' | 'unavailable'

export interface FrameModel {
  id: string
  origin: Vec3
  axes: [Vec3, Vec3, Vec3]
  label: string
}

export interface PhysicalObject {
  id: string
  type: ObjectType
  position: Vec3
  orientation: Quat4
  dimensions: Record<string, number>
  mass: number | null
  dynamic: boolean
  label: string
}

export interface ForceRecord {
  id: string
  kind: ForceKind
  body: string
  offset: Vec3
  vector: Vec3
  magnitude: number
  status: ForceStatus
  range: [number | null, number | null] | null
  symbol: string
  label: string
  regimes: string[] | null
  result_id: string | null
  varies: boolean // its vector changes with time: read it from the timeline samples (vector here = the largest)
}

export interface ConstraintRecord {
  id: string
  type: 'contact' | 'rope' | 'hinge' | 'pin' | 'roller' | 'path' | 'fixed'
  bodies: string[]
  point: Vec3 | null
  normal: Vec3 | null
  label: string
}

export interface VisualObject {
  id: string
  geometry: string
  material: string
  opacity: number
  asset: string | null
}

export interface ForceDisplay {
  force_id: string
  length: number
  capped: boolean
}

export interface Quantity {
  id: string
  symbol: string
  name: string
  value: number | null
  unit: string
  source: 'input' | 'result'
  status: ForceStatus
  range: [number | null, number | null] | null
  note: string
  key: boolean // one of the answers the student should see first
}

export interface Step {
  id: string
  title: string
  text: string
  equation: string
  substituted: string
  equation_tex: string
  substituted_tex: string
  result_ids: string[]
  show: string[]
  key: boolean // a key equation, shown as a panel in analytical view
}

export interface RegimeInfo {
  name: string
  reason: string
  threshold: string
}

export interface Prediction {
  id: string
  question: string
  choices: { id: string; label: string }[]
  answer: string
  kind?: 'check' // asked after the lesson, to check understanding
  explanation?: string
}

/** A labelled marking: the value shown always comes from an input or result id. */
export interface Annotation {
  id: string
  kind: 'label' | 'dimension' | 'arc'
  quantity_id: string | null
  text: string
  caption: string
  points: Vec3[]
  anchor: Vec3
  follows: string | null // a body id: the anchor is relative to that body's position
}

export interface Series {
  id: string
  label: string
  body: string | null
  style: 'solid' | 'dashed'
  color: string // a palette key
  t: number[]
  y: number[]
}

export interface GraphDefinition {
  id: string
  title: string
  x_label: string
  x_unit: string
  y_label: string
  y_unit: string
  series: Series[]
  guides: { y: number; label: string; quantity_id: string }[]
}

export interface Decomposition {
  force: string
  frame: string
  components: { axis: 'x' | 'y' | 'z'; result_id: string; symbol: string }[]
  angle_symbol: string
  angle_result_id: string | null
}

export interface BodySample {
  p: Vec3
  v: Vec3
  a: Vec3
  q: Quat4
  w: Vec3
}

export interface Sample {
  t: number
  bodies: Record<string, BodySample>
  energy: Record<string, number>
  forces: Record<string, Vec3> // vectors of forces that vary with time (N)
}

export interface Segment {
  regime: string
  t0: number
  t1: number
  samples: Sample[]
}

export interface SimEvent {
  id: string
  time: number
  type: string
  description: string
  bodies: string[]
  from_regime: string
  to_regime: string
  pre: Sample
  post: Sample
}

export interface TimelineModel {
  segments: Segment[]
  events: SimEvent[]
  t_end: number
  stop_reason: string
}

export interface CheckModel {
  name: string
  ok: boolean
  value: number
  tolerance: number
  detail: string
}

export interface SceneGraph {
  schema_version: string
  family: string
  title: string
  frames: FrameModel[]
  physical: { objects: PhysicalObject[]; forces: ForceRecord[]; constraints: ConstraintRecord[] }
  // detail_scale: the size of what's being explained (m), for arrows, labels and effects; null: the scene box size
  visual: { objects: VisualObject[]; forces: ForceDisplay[]; newtons_per_metre: number; bounds: [Vec3, Vec3]; detail_scale?: number | null }
  educational: {
    inputs: Quantity[]
    results: Quantity[]
    steps: Step[]
    regime: RegimeInfo
    lesson: Record<string, unknown>[]
    predictions: Prediction[]
    decompositions: Decomposition[]
    annotations: Annotation[]
    graphs: GraphDefinition[]
    assumptions: string[]
  }
  timeline: TimelineModel | null
  checks: CheckModel[]
}

export interface FamilyField {
  id: string
  label: string
  unit: string
  min: number
  max: number
  step: number
  choices: [string, string][]
  group: string // the panel section it belongs in
}

export interface FamilyInfo {
  name: string
  title: string
  description: string
  examples: string[]
  defaults: Record<string, number | string>
  fields: FamilyField[]
}

export interface ComparisonCard {
  inputs: { id: string; symbol: string; from: number; to: number; unit: string }[]
  regime: { from: string; to: string }
  values: { id: string; symbol: string; name: string; from: number | null; to: number; unit: string }[]
  reason: string
}

export interface SolveResponse {
  version: number
  family: string
  params: Record<string, number | string>
  scene: SceneGraph
  comparison: ComparisonCard | null
}

export interface ProblemResponse {
  supported: boolean
  reason: string
  kind?: 'formula' // worked out by the formula engine (no 3D scene)
  family?: string
  params?: Record<string, number | string>
  from_problem?: string[]
  assumed?: string[]
  dropped?: string[]
  analysis?: QuestionAnalysis
  plan?: LearningPlan
  scene?: SceneGraph
  families?: FamilyInfo[]
}

/** What the reader understood about the question (the LLM's reading, checked by code). */
export interface QuestionAnalysis {
  subject: string
  topic: string
  question_type: 'conceptual' | 'numerical'
  belief: string
  reason: string
  assumptions: string[]
}

/** How RealSim will teach it: chosen by code from the question type and the scene. */
export interface LearningPlan {
  strategy: string
  stages: { id: string; title: string; detail: string }[]
}
