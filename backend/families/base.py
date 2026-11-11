"""What every family provides, and helpers they share."""

import math
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel

from simulation.scene import SceneGraph

# Quantities as the problem reader reports them: a number and a unit from a fixed list,
# one list per dimension, so a value of the wrong kind can't be given. Code converts.


class LengthQ(BaseModel):
    value: float
    unit: Literal["m", "cm", "mm", "km", "ft", "in"]


class SpeedQ(BaseModel):
    value: float
    unit: Literal["m/s", "cm/s", "km/h", "ft/s", "mph"]


class MassQ(BaseModel):
    value: float
    unit: Literal["kg", "g", "lbm", "slug"]


class ForceQ(BaseModel):
    value: float
    unit: Literal["N", "kN", "lb", "kip"]


class AngleQ(BaseModel):
    value: float
    unit: Literal["deg", "rad"]


class ForcePerLengthQ(BaseModel):
    value: float
    unit: Literal["N/m", "kN/m", "lb/ft", "lb/in"]


class TimeQ(BaseModel):
    value: float
    unit: Literal["s", "ms", "min"]


@dataclass(frozen=True)
class Field:
    """One input, for the sliders and the parameter panel."""

    id: str
    label: str
    unit: str
    min: float
    max: float
    step: float
    choices: tuple[tuple[str, str], ...] = ()  # for a choice field: (value, label)
    group: str = ""  # the panel section it belongs in, e.g. "Friction"


@dataclass(frozen=True)
class Family:
    name: str
    title: str
    description: str
    examples: tuple[str, ...]
    spec: type[BaseModel]  # what the problem reader fills in (values with units)
    params: type[BaseModel]  # SI values with defaults: what the solver takes
    from_spec: Callable[[BaseModel], tuple[BaseModel, list[str], list[str]]]  # -> (params, from_problem ids, assumed ids)
    solve: Callable[[BaseModel], SceneGraph]
    fields: tuple[Field, ...]
    compare: Callable[[BaseModel, SceneGraph, BaseModel, SceneGraph], dict[str, Any]]
    reader_guide: str = ""  # what each field of `spec` means, for the problem reader
    reader_examples: tuple[tuple[str, BaseModel], ...] = ()  # worked examples: (problem, spec)
    # checks of non-numeric claims against the text: (spec, text) -> (spec, names cleared)
    reader_check: Callable[[BaseModel, str], tuple[BaseModel, list[str]]] | None = None
    # a conceptual question this family answers, and the belief it tests (an example for the reader)
    reader_concept: tuple[str, str] | None = None
    # the curriculum sections this simulation teaches (for the capability dashboard)
    sections: tuple[str, ...] = ()


def fmt(v: float, digits: int = 3) -> str:
    """A result to `digits` significant figures, without scientific notation."""
    if not math.isfinite(v):
        return str(v)
    if v == 0:
        return "0"
    decimals = max(0, digits - 1 - math.floor(math.log10(abs(v))))
    if abs(v) < 0.5 * 10**-decimals:
        return "0"
    return f"{v:.{decimals}f}"


def fmt_in(v: float) -> str:
    """An input as the student gave it: shortest form, no padding zeros."""
    return f"{v:g}"


def boundary(regime_of: Callable[[float], str], lo: float, hi: float, iters: int = 60) -> float | None:
    """Where the regime changes between lo and hi (bisection), or None if it doesn't."""
    r_lo, r_hi = regime_of(lo), regime_of(hi)
    if r_lo == r_hi:
        return None
    for _ in range(iters):
        mid = (lo + hi) / 2
        if regime_of(mid) == r_lo:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def _differs(a: float | None, b: float | None) -> bool:
    if a is None or b is None:
        return a is not b
    return not math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)


def make_compare(keys: list[str]) -> Callable[[BaseModel, SceneGraph, BaseModel, SceneGraph], dict[str, Any]]:
    """A ghost-card comparison for any family: the inputs that changed, the regime, and these key results."""

    def compare(old_p: BaseModel, old: SceneGraph, new_p: BaseModel, new: SceneGraph) -> dict[str, Any]:
        changed = [
            {"id": q.id, "symbol": q.symbol, "from": o.value, "to": q.value, "unit": q.unit}
            for q, o in zip(new.educational.inputs, old.educational.inputs)
            if o.value != q.value
        ]
        olds = {q.id: q for q in old.educational.results}
        news = {q.id: q for q in new.educational.results}
        values = [
            {"id": k, "symbol": news[k].symbol, "name": news[k].name, "from": olds[k].value if k in olds else None, "to": news[k].value, "unit": news[k].unit}
            for k in keys
            if k in news and (k not in olds or _differs(olds[k].value, news[k].value))
        ]
        r_old, r_new = old.educational.regime, new.educational.regime
        if r_old.name != r_new.name:
            reason = f"It changed from {r_old.name} to {r_new.name}: {r_new.reason}."
        else:
            reason = f"Still {r_new.name}: {r_new.reason}."
        return {"inputs": changed, "regime": {"from": r_old.name, "to": r_new.name}, "values": values, "reason": reason}

    return compare
