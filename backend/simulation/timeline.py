"""Event-driven timelines: physics time, independent of how fast anything is drawn.

The event lifecycle, for every impact, regime change or stop:
1. the integrator locates the event time (root finding on the event function);
2. integration stops exactly there;
3. the pre-event state is recorded;
4. the transition rule (impact, regime change) is applied;
5. the post-event state is recorded;
6. a fresh integration starts from that state: no step history carries over;
7. it continues as a new segment.

Interpolation (`Timeline.state_at`) is cubic Hermite for positions (it uses the
velocities), linear for velocities and accelerations, SLERP for orientations,
and never crosses a segment boundary. Sampling at 30, 60 or 120 fps gives the
same state at the same time.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass

import numpy as np

from mechanics.math.rotations import slerp
from mechanics.numerical.integrators import Event, Rhs, Tolerances, integrate

from .state import BodyState, SimulationEvent, SimulationState

Observe = Callable[[float, np.ndarray], SimulationState]


@dataclass
class Regime:
    """One way the system can move (sliding, rolling, holding, flying...) until an event ends it."""

    name: str
    rhs: Rhs | None  # None: nothing moves (a static hold)
    observe: Observe
    events: Sequence[Event] = ()


# (current regime, event name, time, state) -> (next regime or None to stop, state after, event type, description)
Transition = Callable[[Regime, str, float, np.ndarray], tuple[Regime | None, np.ndarray, str, str]]


@dataclass
class TimelineSegment:
    regime: str
    t0: float
    t1: float
    states: list[SimulationState]


@dataclass
class Timeline:
    segments: list[TimelineSegment]
    events: list[SimulationEvent]
    t_end: float
    stop_reason: str

    def segment_at(self, t: float) -> TimelineSegment:
        t = min(max(t, 0.0), self.t_end)
        for seg in self.segments:
            if seg.t0 <= t < seg.t1:
                return seg
        return self.segments[-1]

    def state_at(self, t: float) -> SimulationState:
        seg = self.segment_at(t)
        t = min(max(t, seg.t0), seg.t1)
        ts = [s.time for s in seg.states]
        i = int(np.searchsorted(ts, t, side="right")) - 1
        i = min(max(i, 0), len(ts) - 2) if len(ts) > 1 else 0
        if len(ts) == 1 or ts[i + 1] == ts[i]:
            return seg.states[i]
        a, b = seg.states[i], seg.states[i + 1]
        return interpolate(a, b, t)


def interpolate(a: SimulationState, b: SimulationState, t: float) -> SimulationState:
    dt = b.time - a.time
    u = (t - a.time) / dt
    h00, h10, h01, h11 = 2 * u**3 - 3 * u**2 + 1, u**3 - 2 * u**2 + u, -2 * u**3 + 3 * u**2, u**3 - u**2
    bodies = {}
    for k, sa in a.bodies.items():
        sb = b.bodies[k]
        pos = h00 * sa.position + h10 * dt * sa.velocity + h01 * sb.position + h11 * dt * sb.velocity
        bodies[k] = BodyState(
            pos,
            (1 - u) * sa.velocity + u * sb.velocity,
            (1 - u) * sa.acceleration + u * sb.acceleration,
            slerp(sa.orientation, sb.orientation, u),
            (1 - u) * sa.angular_velocity + u * sb.angular_velocity,
        )
    energy = {k: (1 - u) * a.energy[k] + u * b.energy.get(k, a.energy[k]) for k in a.energy}
    forces = {k: (1 - u) * a.forces[k] + u * b.forces.get(k, a.forces[k]) for k in a.forces}
    return SimulationState(t, bodies, energy, a.regime, forces)


def _sample_times(solver_t: np.ndarray, t0: float, t1: float, dt: float) -> np.ndarray:
    grid = np.arange(t0, t1, dt) if t1 > t0 else np.array([t0])
    return np.unique(np.concatenate([grid, solver_t, [t0, t1]]))


def run(
    regime: Regime,
    y0: np.ndarray,
    t_end: float,
    transition: Transition,
    sample_dt: float = 1 / 240,
    max_events: int = 20,
    tol: Tolerances = Tolerances(),
) -> Timeline:
    t, y = 0.0, np.asarray(y0, dtype=float)
    segments: list[TimelineSegment] = []
    events: list[SimulationEvent] = []
    stop = "time limit"
    while True:
        if regime.rhs is None:  # held still: one constant segment to the end
            states = [regime.observe(t, y), regime.observe(t_end, y)]
            segments.append(TimelineSegment(regime.name, t, t_end, states))
            stop = "holds"
            break
        seg = integrate(regime.rhs, y, t, t_end, regime.events, tol)
        times = _sample_times(seg.t, t, seg.t_end, sample_dt)
        states = [regime.observe(tt, seg.dense(tt)) for tt in times[:-1]] + [regime.observe(seg.t_end, seg.y_end)]
        segments.append(TimelineSegment(regime.name, t, seg.t_end, states))
        if seg.event is None:
            break
        if len(events) >= max_events:
            stop = "too many events"
            break
        nxt, y_post, kind, description = transition(regime, seg.event, seg.t_end, seg.y_end)
        pre = regime.observe(seg.t_end, seg.y_end)
        post = (nxt or regime).observe(seg.t_end, y_post)
        events.append(
            SimulationEvent(f"e{len(events) + 1}", seg.t_end, kind, list(pre.bodies), pre, post, description, regime.name, nxt.name if nxt else "")
        )
        # A guard against switching back and forth on numerical noise.
        if len(events) >= 3 and events[-1].time - events[-3].time < 1e-9 * max(t_end, 1.0) and events[-1].to_regime == events[-3].to_regime:
            stop = "regime chattering"
            break
        if nxt is None:
            stop = kind
            break
        regime, y, t = nxt, y_post, seg.t_end
        if t >= t_end:
            break
    t_final = segments[-1].t1
    return Timeline(segments, events, t_final, stop)
