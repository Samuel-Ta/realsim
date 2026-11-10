"""Invariants every solution is checked against, with configurable tolerances.

These are run on every Solution, not just in tests: a failure is a bug in the
physics engine, and the API reports it rather than showing a wrong animation.
"""

from collections.abc import Callable, Iterable
from dataclasses import dataclass

import numpy as np

from mechanics.forces.force import Force
from mechanics.forces.moments import resultant, resultant_moment

from .state import SimulationState
from .timeline import Timeline


@dataclass(frozen=True)
class Check:
    name: str
    ok: bool
    value: float
    tolerance: float
    detail: str = ""


def static_balance(forces: Iterable[Force], about: np.ndarray, tol: float = 1e-9, rigid: bool = True) -> list[Check]:
    forces = list(forces)
    scale = max([f.magnitude for f in forces] + [1.0])
    f = float(np.linalg.norm(resultant(forces))) / scale
    out = [Check("ΣF = 0", f <= tol, f, tol, "net force relative to the largest force")]
    if rigid:
        lever = max([float(np.linalg.norm(x.point - about)) for x in forces] + [1.0])
        m = float(np.linalg.norm(resultant_moment(forces, about))) / (scale * lever)
        out.append(Check("ΣM = 0", m <= tol, m, tol, "net moment relative to force × size"))
    return out


def _all_states(tl: Timeline) -> list[SimulationState]:
    return [s for seg in tl.segments for s in seg.states]


def energy_drift(tl: Timeline, tol: float, key: str = "total") -> Check:
    """For conservative motion (or with dissipated work included in `total`)."""
    e = np.array([s.energy[key] for s in _all_states(tl)])
    scale = max(float(np.max(np.abs(e))), 1e-12)
    drift = float(np.max(np.abs(e - e[0]))) / scale
    return Check("energy", drift <= tol, drift, tol, "largest change in total energy, relative")


def residual(tl: Timeline, name: str, fn: Callable[[SimulationState], float], tol: float) -> Check:
    worst = max(abs(fn(s)) for s in _all_states(tl))
    return Check(name, worst <= tol, worst, tol)


def no_penetration(tl: Timeline, name: str, clearance: Callable[[SimulationState], float], tol: float = 1e-9, samples: int = 2000) -> Check:
    """Clearance ≥ 0 at the stored states and at many interpolated times in between."""
    worst = min(clearance(s) for s in _all_states(tl))
    for t in np.linspace(0.0, tl.t_end, samples):
        worst = min(worst, clearance(tl.state_at(float(t))))
    return Check(name, worst >= -tol, worst, tol, "smallest clearance (negative = inside)")
