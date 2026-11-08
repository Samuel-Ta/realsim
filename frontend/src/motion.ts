import type { FlightFit } from './types'

export interface Motion {
  pos: (tau: number) => [number, number]
  vel: (tau: number) => [number, number]
  tLand: number
}

// The measured flight, from the fit: x = v0 t, y = h0 + vy0 t - g t^2 / 2. tau is the time after leaving the edge.
export function measuredMotion(f: FlightFit): Motion {
  const v0 = f.v0.value
  const g = f.g.value
  const vy0 = f.launch_vy.value
  const h0 = f.launch_height.value
  const tLand = f.landing_x.value / v0
  return {
    tLand,
    pos: (t) =>
      t < 0
        ? [v0 * t, h0]
        : t <= tLand
          ? [v0 * t, h0 + vy0 * t - 0.5 * g * t * t]
          : [f.landing_x.value, f.ball_radius_m],
    vel: (t) => (t < 0 ? [v0, 0] : t <= tLand ? [v0, vy0 - g * t] : [0, 0]),
  }
}
