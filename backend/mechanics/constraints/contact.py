"""Contact between a body and a surface: a unilateral normal force and Coulomb friction.

ContactSolver tiers (planar contacts, so |f| ≤ μN is exact and linear):
1. Single contact, analytical: `single_contact` (this module).
2. Several contacts, statics: equilibrium with friction inequalities and linear
   programming (`statics.equilibrium`), which gives each force's admissible range.
3. General constrained contact (pyramid LP/LCP, SOCP, complementarity): not in v1.
   Each solver names the formulation it used.
"""

from dataclasses import dataclass
from typing import Literal

import numpy as np

from ..math.vectors import Vec, unit

FORMULATION_SINGLE = "single contact, exact planar Coulomb friction"

Regime = Literal["separates", "holds", "slides"]


@dataclass(frozen=True)
class ContactDecision:
    regime: Regime
    normal: float  # N, ≥ 0
    friction: float  # signed, along the tangent (holds: the friction needed; slides: kinetic)
    friction_needed: float  # |tangential pull| that friction would have to cancel to hold
    friction_available: float  # μs·N
    direction: int  # slides: +1 along the tangent, −1 against; holds/separates: 0
    reason: str
    formulation: str = FORMULATION_SINGLE


def single_contact(applied: Vec, normal: Vec, tangent: Vec, mu_s: float, mu_k: float, velocity_t: float = 0.0, tol: float = 1e-12) -> ContactDecision:
    """Decide what a body does on one surface, given the other forces on it.

    applied: resultant of all other forces (N, world). normal: unit normal out of
    the surface into the body. tangent: unit direction along the surface.
    velocity_t: the body's sliding speed along the tangent (0: at rest).
    """
    if mu_s < 0 or mu_k < 0:
        raise ValueError("friction coefficients can't be negative")
    if mu_k > mu_s + 1e-12:
        raise ValueError("kinetic friction can't exceed static friction")
    n, t = unit(normal), unit(tangent)
    N = -float(np.dot(applied, n))
    pull = float(np.dot(applied, t))
    scale = max(1.0, float(np.linalg.norm(applied)))
    if N < -tol * scale:
        return ContactDecision("separates", 0.0, 0.0, abs(pull), 0.0, 0, "the other forces pull it away from the surface, so the contact can't push: it lifts off")
    N = max(N, 0.0)
    available = mu_s * N
    if abs(velocity_t) > tol:
        d = 1 if velocity_t > 0 else -1
        return ContactDecision("slides", N, -d * mu_k * N, abs(pull), available, d, "it is already sliding, so kinetic friction μk·N opposes the motion")
    if abs(pull) <= available + tol * scale:
        return ContactDecision("holds", N, -pull, abs(pull), available, 0, "the friction needed is within what static friction can give")
    d = 1 if pull > 0 else -1
    return ContactDecision("slides", N, -d * mu_k * N, abs(pull), available, d, "the pull along the surface is more than static friction can give")
