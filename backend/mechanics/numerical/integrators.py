"""ODE integration with located events, via scipy's solve_ivp (DOP853 by default).

Each call integrates one segment from a given state. The caller restarts a
fresh call after every event, so no step history crosses a discontinuity.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass

import numpy as np
from scipy.integrate import solve_ivp

Rhs = Callable[[float, np.ndarray], np.ndarray]


@dataclass(frozen=True)
class Event:
    """A terminal event: g(t, y) crosses zero in the given direction (−1 downwards, +1 upwards, 0 either)."""

    name: str
    g: Callable[[float, np.ndarray], float]
    direction: float = 0.0


@dataclass
class Segment:
    t: np.ndarray  # the solver's own steps
    y: np.ndarray  # shape (n_state, len(t))
    dense: Callable[[float], np.ndarray]
    event: str | None  # which event ended it (None: reached t_end)
    t_end: float
    y_end: np.ndarray


@dataclass(frozen=True)
class Tolerances:
    rtol: float = 1e-10
    atol: float = 1e-12
    max_step: float = np.inf
    method: str = "DOP853"


def integrate(rhs: Rhs, y0: np.ndarray, t0: float, t_end: float, events: Sequence[Event] = (), tol: Tolerances = Tolerances()) -> Segment:
    if t_end <= t0:
        raise ValueError("t_end must be after t0")
    y0 = np.asarray(y0, dtype=float)
    guard = 1e-9 * (t_end - t0)  # an event already at zero when the segment starts is not a new event
    wrapped = []
    for ev in events:
        g0 = ev.g(t0, y0)

        def fn(t, y, ev=ev, g0=g0):
            v = ev.g(t, y)
            if t - t0 < guard and abs(v) < 1e-12:
                return 1e-12 if (ev.direction < 0 or (ev.direction == 0 and g0 >= 0)) else -1e-12
            return v

        fn.terminal = True
        fn.direction = ev.direction
        wrapped.append(fn)
    sol = solve_ivp(rhs, (t0, t_end), y0, method=tol.method, rtol=tol.rtol, atol=tol.atol, max_step=tol.max_step, events=wrapped or None, dense_output=True)
    if sol.status == -1:
        raise RuntimeError(f"integration failed: {sol.message}")
    which = None
    if sol.status == 1:
        for i, te in enumerate(sol.t_events):
            if len(te):
                which = events[i].name
                break
    return Segment(sol.t, sol.y, sol.sol, which, float(sol.t[-1]), sol.y[:, -1].copy())
