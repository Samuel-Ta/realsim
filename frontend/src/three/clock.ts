// The playback clock: simulation time, advanced by the renderer's frames but never tied to them.
// Speed, pause, reverse, scrub and single steps only change how fast we read the timeline.

type Listener = () => void

export interface Clock {
  t: number
  end: number
  playing: boolean
  speed: number // 0.25 … 2
  direction: 1 | -1
  /** Playback-rate shaping at simulation time t (physics moments). Changes only how fast the
   * timeline is read, never the physics. */
  rate: ((t: number) => number) | null
  advance: (dt: number) => void
  play: () => void
  pause: () => void
  seek: (t: number) => void
  step: (dt: number) => void
  setSpeed: (s: number) => void
  reverse: () => void
  subscribe: (fn: Listener) => () => void
  onPass: (time: number, fn: Listener) => () => void
}

export function createClock(end = 0): Clock {
  const listeners = new Set<Listener>()
  const passes = new Set<{ time: number; fn: Listener }>()
  const notify = () => listeners.forEach((l) => l())
  const firePasses = (from: number, to: number) => {
    if (to <= from) return
    for (const p of passes) if (p.time > from && p.time <= to) p.fn()
  }
  const c: Clock = {
    t: 0,
    end,
    playing: false,
    speed: 0.5,
    direction: 1,
    rate: null,
    advance(dt) {
      if (!c.playing || c.end <= 0) return
      const from = c.t
      const next = c.t + c.direction * dt * c.speed * (c.rate ? c.rate(c.t) : 1)
      c.t = Math.min(Math.max(next, 0), c.end)
      if (c.direction > 0) firePasses(from, c.t)
      if (c.t === c.end || c.t === 0) c.playing = false
      notify()
    },
    play() {
      if (c.direction > 0 && c.t >= c.end) c.t = 0
      if (c.direction < 0 && c.t <= 0) c.t = c.end
      c.playing = true
      notify()
    },
    pause() {
      c.playing = false
      notify()
    },
    seek(t) {
      c.t = Math.min(Math.max(t, 0), c.end)
      notify()
    },
    step(dt) {
      c.playing = false
      c.seek(c.t + dt)
    },
    setSpeed(s) {
      c.speed = Math.min(Math.max(s, 0.1), 4)
      notify()
    },
    reverse() {
      c.direction = c.direction > 0 ? -1 : 1
      notify()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    onPass(time, fn) {
      const p = { time, fn }
      passes.add(p)
      return () => passes.delete(p)
    },
  }
  return c
}
