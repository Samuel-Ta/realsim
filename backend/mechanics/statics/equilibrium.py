"""Equilibrium of particles and rigid bodies with unknown forces, judged by the feasible set.

The equations ΣF = 0 (and ΣM = 0 for rigid bodies) give A·x = b, where x are the
unknown force magnitudes (along known directions) or couple magnitudes.

1. Scaling. Rows are divided by their physical size (forces by a characteristic
   force, moments by force × length) and unknowns by their expected size:
   Ã = D_r·A·D_c, b̃ = D_r·b. The verdict then doesn't depend on N vs kN or m vs mm.
2. Diagnostic. An SVD of Ã and [Ã|b̃] gives the effective ranks (tolerance
   max(m, n)·ε·σ_max), the nullity and the unknowns along free directions.
3. Verdict. Equalities plus the inequalities (a cable only pulls, a contact
   only pushes, |f| ≤ μ·N) define the feasible set. Where they are linear, each
   unknown is minimised and maximised over it with linear programming:
   infeasible / unique / bounded_indeterminate / partially_unbounded / unbounded.

A least-squares answer is never reported as physical.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Literal

import numpy as np
from scipy.optimize import linprog

from ..forces.force import Couple, Force
from ..forces.moments import moment
from ..math.vectors import Vec, unit

Verdict = Literal["unique", "infeasible", "bounded_indeterminate", "partially_unbounded", "unbounded"]


@dataclass(frozen=True)
class Body:
    id: str
    reference: Vec  # moments are taken about this point
    rigid: bool = False  # a particle has force equations only


@dataclass(frozen=True)
class Action:
    """How an unknown acts on one body: along a direction, at a point (a couple: about an axis)."""

    body: str
    direction: Vec
    point: Vec | None = None


@dataclass(frozen=True)
class Unknown:
    id: str
    kind: str  # tension, normal, friction, reaction, couple, applied
    label: str
    acts: tuple[Action, ...]
    lower: float | None = None  # e.g. 0: a cable can only pull
    upper: float | None = None
    couple: bool = False
    scale: float | None = None  # expected size, for scaling; defaults to the characteristic force (or moment)
    bound_reason: str = ""  # why the bounds exist, for messages ("a cable can only pull")


@dataclass(frozen=True)
class Inequality:
    """Σ coeffs[id]·x[id] ≤ rhs, e.g. friction: f − μ·N ≤ 0 and −f − μ·N ≤ 0."""

    coeffs: dict[str, float]
    rhs: float
    reason: str


@dataclass
class EquilibriumResult:
    verdict: Verdict
    values: dict[str, float | None]  # each unknown that has a single value
    ranges: dict[str, tuple[float | None, float | None]]  # feasible range; None = unbounded that way
    rank: int
    rank_augmented: int
    nullity: int
    free_unknowns: list[str]
    message: str
    violations: list[str] = field(default_factory=list)

    def value(self, uid: str) -> float:
        v = self.values.get(uid)
        if v is None:
            raise KeyError(f"{uid} has no single value ({self.verdict})")
        return v


def effective_rank(m: np.ndarray) -> tuple[int, np.ndarray, np.ndarray]:
    """Rank from the singular values, with tolerance max(rows, cols)·ε·σ_max. Returns (rank, s, Vt)."""
    if m.size == 0:
        return 0, np.zeros(0), np.zeros((0, m.shape[1] if m.ndim == 2 else 0))
    _, s, vt = np.linalg.svd(m)
    tol = max(m.shape) * np.finfo(float).eps * (s[0] if s.size else 0.0)
    return int(np.sum(s > tol)), s, vt


def solve_equilibrium(
    bodies: Sequence[Body],
    forces: Iterable[Force],
    unknowns: Sequence[Unknown],
    inequalities: Sequence[Inequality] = (),
    couples: Iterable[Couple] = (),
    planar: bool = True,
) -> EquilibriumResult:
    forces, couples = list(forces), list(couples)
    by_id = {b.id: b for b in bodies}
    ids = [u.id for u in unknowns]
    if len(set(ids)) != len(ids):
        raise ValueError("unknown ids must be unique")
    for f in forces:
        if f.body not in by_id:
            raise ValueError(f"force {f.id} acts on unknown body {f.body}")
    for u in unknowns:
        for a in u.acts:
            if a.body not in by_id:
                raise ValueError(f"unknown {u.id} acts on unknown body {a.body}")
            if not u.couple and a.point is None:
                raise ValueError(f"unknown force {u.id} needs a point of application")

    # Which rows: planar keeps Fx, Fy (and Mz); 3D keeps all three of each.
    f_axes = [0, 1] if planar else [0, 1, 2]
    m_axes = [2] if planar else [0, 1, 2]
    rows: list[tuple[str, str, int]] = []  # (body, "F"|"M", axis)
    for b in bodies:
        rows += [(b.id, "F", k) for k in f_axes]
        if b.rigid:
            rows += [(b.id, "M", k) for k in m_axes]
    row_index = {r: i for i, r in enumerate(rows)}
    m, n = len(rows), len(unknowns)

    A = np.zeros((m, n))
    b = np.zeros(m)
    for j, u in enumerate(unknowns):
        for a in u.acts:
            d = unit(a.direction)
            body = by_id[a.body]
            if u.couple:
                if body.rigid:
                    for k in m_axes:
                        A[row_index[(body.id, "M", k)], j] += d[k]
                continue
            for k in f_axes:
                A[row_index[(body.id, "F", k)], j] += d[k]
            if body.rigid:
                mo = moment(a.point - body.reference, d)
                for k in m_axes:
                    A[row_index[(body.id, "M", k)], j] += mo[k]
    for f in forces:
        body = by_id[f.body]
        for k in f_axes:
            b[row_index[(body.id, "F", k)]] -= f.vector[k]
        if body.rigid:
            mo = moment(f.point - body.reference, f.vector)
            for k in m_axes:
                b[row_index[(body.id, "M", k)]] -= mo[k]
    for c in couples:
        body = by_id[c.body]
        if body.rigid:
            for k in m_axes:
                b[row_index[(body.id, "M", k)]] -= c.moment[k]

    # Characteristic sizes, from the problem itself.
    f_char = max([np.linalg.norm(f.vector) for f in forces] + [np.linalg.norm(c.moment) for c in couples] + [0.0]) or 1.0
    lengths = [np.linalg.norm(f.point - by_id[f.body].reference) for f in forces]
    lengths += [np.linalg.norm(a.point - by_id[a.body].reference) for u in unknowns for a in u.acts if a.point is not None]
    l_char = max(lengths + [0.0]) or 1.0  # only used by moment rows, which particles don't have
    Dr = np.array([1.0 / f_char if kind == "F" else 1.0 / (f_char * l_char) for _, kind, _ in rows])
    Dc = np.array([u.scale or (f_char * l_char if u.couple else f_char) for u in unknowns])
    At = (Dr[:, None] * A) * Dc[None, :]
    bt = Dr * b

    rank, _, vt = effective_rank(At)
    rank_aug, _, _ = effective_rank(np.column_stack([At, bt]))
    nullity = n - rank
    free = [ids[j] for j in range(n) if nullity and np.any(np.abs(vt[rank:, j]) > 1e-9)]

    if rank_aug > rank:
        return EquilibriumResult(
            "infeasible", {i: None for i in ids}, {i: (None, None) for i in ids}, rank, rank_aug, nullity, free,
            "No set of these forces can balance the loads: the equilibrium equations contradict each other.",
            ["the equilibrium equations are inconsistent (no support can resist the load in some direction)"],
        )

    has_limits = bool(inequalities) or any(u.lower is not None or u.upper is not None for u in unknowns)
    if nullity == 0:
        xt, *_ = np.linalg.lstsq(At, bt, rcond=None)
        x = xt * Dc
        values = dict(zip(ids, (float(v) for v in x)))
        violations = _violations(values, unknowns, inequalities)
        if violations:
            return EquilibriumResult(
                "infeasible", {i: None for i in ids}, {i: (None, None) for i in ids}, rank, rank_aug, 0, [],
                "Equilibrium would need forces these supports can't give: " + "; ".join(violations) + ".", violations,
            )
        return EquilibriumResult(
            "unique", values, {i: (v, v) for i, v in values.items()}, rank, rank_aug, 0, [], "Statically determinate: one solution."
        )

    # Several solutions satisfy the equalities: the limits decide what is physically possible.
    bounds = [
        (None if u.lower is None else u.lower / Dc[j], None if u.upper is None else u.upper / Dc[j]) for j, u in enumerate(unknowns)
    ]
    A_ub, b_ub = None, None
    if inequalities:
        col = {uid: j for j, uid in enumerate(ids)}
        A_ub = np.zeros((len(inequalities), n))
        b_ub = np.zeros(len(inequalities))
        for i, ineq in enumerate(inequalities):
            for uid, c in ineq.coeffs.items():
                A_ub[i, col[uid]] = c * Dc[col[uid]] / f_char
            b_ub[i] = ineq.rhs / f_char

    def lp(c: np.ndarray):
        return linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=At, b_eq=bt, bounds=bounds, method="highs")

    feasible = lp(np.zeros(n))
    if feasible.status == 2:
        return EquilibriumResult(
            "infeasible", {i: None for i in ids}, {i: (None, None) for i in ids}, rank, rank_aug, nullity, free,
            "No combination of these forces stays within their limits ("
            + "; ".join(sorted({u.bound_reason for u in unknowns if u.bound_reason} | {q.reason for q in inequalities}))
            + ").",
            ["the limits can't all be met"],
        )
    if feasible.status != 0:
        raise RuntimeError(f"linear program failed: {feasible.message}")

    ranges: dict[str, tuple[float | None, float | None]] = {}
    values: dict[str, float | None] = {}
    tol = 1e-7
    for j, uid in enumerate(ids):
        e = np.zeros(n)
        e[j] = 1.0
        lo, hi = lp(e), lp(-e)
        lo_v = None if lo.status == 3 else float(lo.fun) * Dc[j]
        hi_v = None if hi.status == 3 else float(-hi.fun) * Dc[j]
        ranges[uid] = (lo_v, hi_v)
        single = lo_v is not None and hi_v is not None and abs(hi_v - lo_v) <= tol * Dc[j]
        values[uid] = (lo_v + hi_v) / 2 if single else None

    bounded = [uid for uid in ids if None not in ranges[uid]]
    if len(bounded) == n and all(values[uid] is not None for uid in ids):
        verdict: Verdict = "unique"
        message = "One solution: the limits on the forces leave only one possibility."
    elif len(bounded) == n:
        verdict = "bounded_indeterminate"
        message = "Statically indeterminate, but bounded: several force combinations balance the loads, each within a range."
    elif bounded:
        verdict = "partially_unbounded"
        message = "Statically indeterminate: some forces have a range, others could be arbitrarily large."
    else:
        verdict = "unbounded"
        message = "Statically indeterminate: the forces could be arbitrarily large without upsetting equilibrium."
    return EquilibriumResult(verdict, values, ranges, rank, rank_aug, nullity, free, message)


def _violations(values: dict[str, float], unknowns: Sequence[Unknown], inequalities: Sequence[Inequality]) -> list[str]:
    out = []
    size = 1e-9 * max([1.0] + [abs(v) for v in values.values()])  # rounding, relative to the forces involved
    for u in unknowns:
        v = values[u.id]
        if u.lower is not None and v < u.lower - size:
            out.append(f"{u.label} would be {v:.4g}, below its limit {u.lower:g}" + (f" ({u.bound_reason})" if u.bound_reason else ""))
        if u.upper is not None and v > u.upper + size:
            out.append(f"{u.label} would be {v:.4g}, above its limit {u.upper:g}" + (f" ({u.bound_reason})" if u.bound_reason else ""))
    for q in inequalities:
        lhs = sum(c * values[uid] for uid, c in q.coeffs.items())
        if lhs > q.rhs + size:
            out.append(q.reason)
    return out


def tension(uid: str, label: str, body: str, point: Vec, towards: Vec) -> Unknown:
    """A cable or rope on a body: pulls along `towards` (from the body to the anchor), never pushes."""
    return Unknown(uid, "tension", label, (Action(body, unit(towards), np.asarray(point, float)),), lower=0.0, bound_reason="a cable can only pull")


def push(uid: str, label: str, body: str, point: Vec, normal: Vec, kind: str = "normal") -> Unknown:
    """A contact or roller: pushes along the normal into the body, never pulls."""
    return Unknown(uid, kind, label, (Action(body, unit(normal), np.asarray(point, float)),), lower=0.0, bound_reason="a contact can only push")


def free_component(uid: str, label: str, body: str, point: Vec, axis: Vec, kind: str = "reaction") -> Unknown:
    """A reaction component that may take either sign (a pin's x or y component)."""
    return Unknown(uid, kind, label, (Action(body, unit(axis), np.asarray(point, float)),))
