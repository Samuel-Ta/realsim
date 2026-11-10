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
