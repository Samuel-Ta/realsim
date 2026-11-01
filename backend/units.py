"""Unit conversion to SI. The LLM reports values in the units the problem used;
conversion happens here, deterministically."""

from typing import Protocol

LENGTH_UNITS: dict[str, float] = {"m": 1.0, "cm": 0.01, "mm": 0.001, "ft": 0.3048, "in": 0.0254}
SPEED_UNITS: dict[str, float] = {
    "m/s": 1.0,
    "cm/s": 0.01,
    "km/h": 1.0 / 3.6,
    "ft/s": 0.3048,
    "mph": 0.44704,
}
ACCELERATION_UNITS: dict[str, float] = {"m/s^2": 1.0, "ft/s^2": 0.3048}


class HasValueUnit(Protocol):
    value: float
    unit: str


def _convert(q: HasValueUnit, table: dict[str, float], kind: str) -> float:
    try:
        factor = table[q.unit]
    except KeyError:
        raise ValueError(f"unknown {kind} unit {q.unit!r}; expected one of {list(table)}") from None
    return q.value * factor


def to_si_length(q: HasValueUnit) -> float:
    return _convert(q, LENGTH_UNITS, "length")


def to_si_speed(q: HasValueUnit) -> float:
    return _convert(q, SPEED_UNITS, "speed")


def to_si_acceleration(q: HasValueUnit) -> float:
    return _convert(q, ACCELERATION_UNITS, "acceleration")
