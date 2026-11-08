// Mirrors backend/schemas.py. Keep the two in sync.

export interface Quantity {
  value: number
  unit: string
}

export type AskedFor = 'time_of_flight' | 'range' | 'impact_speed' | 'impact_angle' | 'trajectory'

export interface ProblemSpec {
  scenario: 'horizontal_launch' | 'ramp_launch' | 'unsupported'
  motion: 'rolling_ball' | 'sliding' | 'unspecified'
  table_height: Quantity | null
  launch_speed: Quantity | null
  ramp_height: Quantity | null
  g: Quantity | null
  asked_for: AskedFor[]
  assumptions: string[]
  missing: string[]
  unsupported_reason: string | null
}

export type LaunchSpeedSource = 'given' | 'ramp_rolling_sphere' | 'ramp_sliding' | 'missing'

export interface RampSpeeds {
  rolling_sphere_m_s: number
  sliding_m_s: number
  used: 'rolling_sphere'
}

export interface ParsedProblem {
  spec: ProblemSpec
  table_height_m: number | null
  launch_speed_m_s: number | null
  ramp_height_m: number | null
  g_m_s2: number
  g_assumed: boolean
  launch_speed_source: LaunchSpeedSource
  ramp_speeds: RampSpeeds | null
}

export interface SimulateRequest {
  table_height_m: number
  launch_speed_m_s: number
  g_m_s2: number
  n_points?: number
}

export interface SimulateResponse {
  model: 'horizontal_launch'
  t: number[]
  x: number[]
  y: number[]
  time_of_flight_s: number
  range_m: number
  impact: { vx_m_s: number; vy_m_s: number; speed_m_s: number; angle_deg: number }
  equations: string[]
}

export interface Health {
  status: 'ok'
  llm_provider: string
  llm_configured: boolean
  llm_detail: string | null
}

// --- Video measurement ---

export interface VideoInfo {
  video_id: string
  fps: number
  frame_count: number
  width: number
  height: number
  duration_s: number
  synthetic: boolean
  truth: { g: number; v0: number; h: number; ball_diameter: number } | null // the values a synthetic sample was made with
}

export interface Point {
  x: number
  y: number
}

export type MarkKey = 'ball' | 'ruler_a' | 'ruler_b' | 'table_edge' | 'floor'

// The scale comes from either a ruler in the shot or the ball's known size.
export type MeasureRequest = {
  capture_fps?: number // the real recording rate, when the file's is wrong (slow motion)
  frame_index: number
  ball: Point
  table_edge: Point
  floor: Point
} & (
  | { ruler_a: Point; ruler_b: Point; ruler_length_m: number; ruler_sigma_m: number }
  | { ball_diameter_m: number; ball_diameter_sigma_m: number }
)

export interface MeasureResponse {
  frames_total: number
  width: number
  height: number
  frames_found: number
  fps: number
  t: number[]
  x_m: (number | null)[]
  y_m: (number | null)[]
  x_px: (number | null)[]
  y_px: (number | null)[]
  m_per_px: number
  scale_rel_sigma: number
  table_height_m: { value: number; sigma: number }
  color_hsv: { lower: number[]; upper: number[] }
  limitations: string[]
  fit: FlightFit | null // null if the flight could not be fitted; see fit_error
  fit_error: string | null
  ball_rgb: string // the ball's colour in the video, "#rrggbb"
}

// --- Fitting, comparison, investigation ---

export interface Estimate {
  value: number
  sigma: number // 1-sigma, budget combined in quadrature
  budget: Record<string, number> // fit, calibration, origin
}

export interface FlightFit {
  g: Estimate
  v0: Estimate
  x_accel: Estimate
  launch_height: Estimate
  launch_vy: Estimate
  landing_x: Estimate
  ball_radius_m: number
  n_points: number
  frames_used: number[]
  frames_rejected: number[]
  residual_rms_px: number
  camera_roll_deg: number
  camera_roll_sigma_deg: number
  camera_tilt_deg: number
  camera_angle_precision_deg: number
  scale_source: 'ruler' | 'ball'
  world_to_px: number[][] // homography from metres to video pixels
  t_launch: number
  curve_x: number[]
  curve_y: number[]
  notes: string[]
  table_height_m: { value: number; sigma: number }
  scale_rel_sigma: number
  fps: number
}

export interface Prediction {
  table_height_m: number
  launch_speed_m_s: number
  g_m_s2: number
  g_source: 'assumed' | 'given' | 'entered'
  launch_speed_source: LaunchSpeedSource | 'entered'
  ramp_height_m: number | null
}

export interface CompareRequest {
  prediction: Prediction
  trials: FlightFit[]
}

export interface CombinedValue {
  value: number
  sigma: number
  n: number
  spread: number | null
  chi2_dof: number | null
  note: string
}

export interface ComparisonRow {
  id: string
  quantity: string
  unit: string
  predicted: number
  predicted_sigma: number
  predicted_basis: string
  measured: CombinedValue
  difference: number
  relative: number | null
  z: number
  verdict: 'agrees' | 'marginal' | 'differs'
  uses_measured_inputs: boolean
}

export interface Check {
  id: string
  status: 'ok' | 'flag' | 'info'
  title: string
  detail: string
}

export interface CandidateCause {
  id: string
  cause: string
  evidence: string[]
  strength: 'direct' | 'weak'
}

export interface CompareResponse {
  rows: ComparisonRow[]
  checks: Check[]
  limitations: { id: string; text: string }[]
  n_trials: number
  candidates: CandidateCause[]
}

export interface Cause {
  title: string
  likelihood: 'likely' | 'possible' | 'unlikely'
  explanation: string
  evidence: string[]
  test: string
}

export interface Investigation {
  summary: string
  causes: Cause[]
  next_trial: string
  caveat: string
}

export interface InvestigationResult {
  investigation: Investigation
  dropped_causes: number
  unsupported_numbers: string[]
  guards: string[]
}

export interface QA {
  question: string
  answer: string
}

export interface AnswerResult {
  answer: string
  evidence: string[]
  unsupported_numbers: string[]
}

// Frontend only: one tracked video = one trial.
export interface Trial {
  videoId: string
  n: number // trial number shown to the student
  m: MeasureResponse
}

// --- Mystery experiments ---

export interface Suspect {
  id: string
  title: string
}

export interface MysteryCase {
  video: VideoInfo
  problem: string
  stated: { table_height_m: number; launch_speed_m_s: number; g_m_s2: number }
  ruler_length_m: number
  suspects: Suspect[]
}

export interface MysteryReveal {
  correct: boolean
  answer_id: string
  answer_title: string
  explanation: string
  evidence: string[]
  real: Record<string, number>
}

// --- Buddy ---

export type BuddyAction = 'say' | 'play' | 'freeze' | 'velocity' | 'gravity' | 'ghost' | 'row' | 'check' | 'clear'

export interface BuddyStep {
  say: string
  action: BuddyAction
  target: string | null
}

export interface BuddyAnswer {
  steps: BuddyStep[]
  source: 'code' | 'ai' | 'code_ai_unavailable'
  guards: string[]
}

export interface BallSuggestion {
  frame_index: number
  x: number
  y: number
}
