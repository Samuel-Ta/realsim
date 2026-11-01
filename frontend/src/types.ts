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
