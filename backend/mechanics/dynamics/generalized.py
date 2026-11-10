"""Equations of motion in generalized coordinates: M(q)·q̈ + C(q, q̇) + G(q) = Q(t, q, q̇).

- M: mass matrix. C: velocity-dependent terms. G: gravity and other potential terms.
- Q: applied and non-conservative generalized forces (friction, drag, applied loads).

Two ways to handle constraints, both returning a ConstraintResult:
1. Minimal coordinates: q is chosen so the constraints hold by construction.
   Constraint forces are recovered afterwards by force balance (`recover`).
2. Constraint equations Φ(q, t) = 0 with Lagrange multipliers:
   [M  Jᵀ][ q̈ ]   [Q − C − G                    ]
   [J  0 ][−λ ] = [−J̇q̇ − 2α·Φ̇ − β²·Φ (Baumgarte)]
   so M·q̈ + C + G = Q + Jᵀλ, and λ are the constraint forces.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

import numpy as np

from ..statics.equilibrium import effective_rank

Vector = np.ndarray
ForceStatus = Literal["unique", "bounded", "indeterminate", "unavailable"]


@dataclass(frozen=True)
class ConstraintForce:
    value: float | None
    status: ForceStatus
    range: tuple[float | None, float | None] | None = None
    note: str = ""


@dataclass
class ConstraintResult:
    accelerations: Vector
    constraint_forces: dict[str, ConstraintForce]
    residuals: dict[str, float] = field(default_factory=dict)
    constraint_status: str = "ok"


def _zero(n: int) -> Callable:
    return lambda *args: np.zeros(n)


@dataclass
class GeneralizedSystem:
    """Minimal coordinates: the constraints are built into the choice of q."""

    n: int
    M: Callable[[Vector], np.ndarray]
    G: Callable[[Vector], Vector] = None  # type: ignore[assignment]
    C: Callable[[Vector, Vector], Vector] = None  # type: ignore[assignment]
    Q: Callable[[float, Vector, Vector], Vector] = None  # type: ignore[assignment]

    def __post_init__(self) -> None:
        self.G = self.G or _zero(self.n)
        self.C = self.C or _zero(self.n)
        self.Q = self.Q or _zero(self.n)

    def qdd(self, t: float, q: Vector, qd: Vector) -> Vector:
        m = np.atleast_2d(self.M(q))
        rhs = np.atleast_1d(self.Q(t, q, qd)) - np.atleast_1d(self.C(q, qd)) - np.atleast_1d(self.G(q))
        return np.linalg.solve(m, rhs)

    def rhs(self, t: float, y: Vector) -> Vector:
        q, qd = y[: self.n], y[self.n :]
        return np.concatenate([qd, self.qdd(t, q, qd)])

    def solve(self, t: float, q: Vector, qd: Vector, recover: Callable[[Vector], dict[str, ConstraintForce]] | None = None) -> ConstraintResult:
        """Accelerations, plus constraint forces recovered by force balance if a recovery rule is given."""
        a = self.qdd(t, q, qd)
        forces = recover(a) if recover else {}
        return ConstraintResult(a, forces, {}, "ok")


@dataclass
class ConstrainedSystem:
    """Redundant coordinates with explicit constraints Φ(q, t) = 0, solved with multipliers."""

    n: int
    M: Callable[[Vector], np.ndarray]
    phi: Callable[[Vector, float], Vector]
    J: Callable[[Vector, float], np.ndarray]
    Jdot_qd: Callable[[Vector, Vector, float], Vector]  # J̇·q̇
    names: tuple[str, ...]  # one per constraint, for the forces
    G: Callable[[Vector], Vector] = None  # type: ignore[assignment]
    C: Callable[[Vector, Vector], Vector] = None  # type: ignore[assignment]
    Q: Callable[[float, Vector, Vector], Vector] = None  # type: ignore[assignment]
    alpha: float = 10.0  # Baumgarte stabilisation: pulls drift back to Φ = 0
    beta: float = 10.0

    def __post_init__(self) -> None:
        self.G = self.G or _zero(self.n)
        self.C = self.C or _zero(self.n)
        self.Q = self.Q or _zero(self.n)

    def solve(self, t: float, q: Vector, qd: Vector) -> ConstraintResult:
        m = np.atleast_2d(self.M(q))
        J = np.atleast_2d(self.J(q, t))
        k = J.shape[0]
        phi = np.atleast_1d(self.phi(q, t))
        phid = J @ qd
        top = np.atleast_1d(self.Q(t, q, qd)) - np.atleast_1d(self.C(q, qd)) - np.atleast_1d(self.G(q))
        bottom = -np.atleast_1d(self.Jdot_qd(q, qd, t)) - 2 * self.alpha * phid - self.beta**2 * phi
        K = np.block([[m, J.T], [J, np.zeros((k, k))]])
        rhs = np.concatenate([top, bottom])
        rank_J, _, _ = effective_rank(J)
        residuals = {f"phi:{n}": float(abs(p)) for n, p in zip(self.names, phi)}
        if rank_J == k:
            sol = np.linalg.solve(K, rhs)
            lam = -sol[self.n :]
            forces = {n: ConstraintForce(float(v), "unique") for n, v in zip(self.names, lam)}
            return ConstraintResult(sol[: self.n], forces, residuals, "ok")
        # Redundant constraints: the motion is still determined, the multipliers are not.
        sol, *_ = np.linalg.lstsq(K, rhs, rcond=None)
        forces = {n: ConstraintForce(None, "indeterminate", None, "redundant constraints: this force isn't determined") for n in self.names}
        return ConstraintResult(sol[: self.n], forces, residuals, "redundant constraints")

    def rhs(self, t: float, y: Vector) -> Vector:
        q, qd = y[: self.n], y[self.n :]
        return np.concatenate([qd, self.solve(t, q, qd).accelerations])
