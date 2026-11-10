"""Unit conversion to SI. The LLM reports values in the units the problem used;
conversion happens here, deterministically."""

import re
from typing import Literal, Protocol

LENGTH_UNITS: dict[str, float] = {"m": 1.0, "cm": 0.01, "mm": 0.001, "km": 1000.0, "ft": 0.3048, "in": 0.0254}
SPEED_UNITS: dict[str, float] = {
    "m/s": 1.0,
    "cm/s": 0.01,
    "km/h": 1.0 / 3.6,
    "ft/s": 0.3048,
    "mph": 0.44704,
}
ACCELERATION_UNITS: dict[str, float] = {"m/s^2": 1.0, "ft/s^2": 0.3048}
MASS_UNITS: dict[str, float] = {"kg": 1.0, "g": 0.001, "lbm": 0.45359237, "slug": 14.593903}
FORCE_UNITS: dict[str, float] = {"N": 1.0, "kN": 1000.0, "lb": 4.4482216152605, "kip": 4448.2216152605}  # lb: pound-force
ANGLE_UNITS: dict[str, float] = {"deg": 1.0, "rad": 180.0 / 3.141592653589793}  # SI-side angles are kept in degrees
FORCE_PER_LENGTH_UNITS: dict[str, float] = {"N/m": 1.0, "kN/m": 1000.0, "lb/ft": 14.593903, "lb/in": 175.12683}
TIME_UNITS: dict[str, float] = {"s": 1.0, "ms": 0.001, "min": 60.0}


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


def to_si_mass(q: HasValueUnit) -> float:
    return _convert(q, MASS_UNITS, "mass")


def to_si_force(q: HasValueUnit) -> float:
    return _convert(q, FORCE_UNITS, "force")


def to_si_angle(q: HasValueUnit) -> float:
    """Degrees (angles are the one quantity kept in degrees on the SI side, named *_deg)."""
    return _convert(q, ANGLE_UNITS, "angle")


def to_si_force_per_length(q: HasValueUnit) -> float:
    return _convert(q, FORCE_PER_LENGTH_UNITS, "force per length")


def to_si_time(q: HasValueUnit) -> float:
    return _convert(q, TIME_UNITS, "time")


# --- Quantities written in problem text ---------------------------------------

Dimension = Literal["length", "speed", "acceleration", "mass", "force", "angle", "force_per_length", "time"]

# How units are written in problems -> (dimension, factor to SI)
_TEXT_UNITS: dict[str, tuple[Dimension, float]] = {
    **{u: ("acceleration", f) for u, f in ACCELERATION_UNITS.items()},
    "m/s2": ("acceleration", 1.0), "m/s²": ("acceleration", 1.0),
    "ft/s2": ("acceleration", 0.3048), "ft/s²": ("acceleration", 0.3048),
    **{u: ("speed", f) for u, f in SPEED_UNITS.items()},
    "km/hr": ("speed", 1.0 / 3.6), "kph": ("speed", 1.0 / 3.6),
    "meters per second": ("speed", 1.0), "metres per second": ("speed", 1.0),
    **{u: ("length", f) for u, f in LENGTH_UNITS.items()},
    "meters": ("length", 1.0), "metres": ("length", 1.0), "meter": ("length", 1.0), "metre": ("length", 1.0),
    "centimeters": ("length", 0.01), "centimetres": ("length", 0.01),
    "centimeter": ("length", 0.01), "centimetre": ("length", 0.01),
    "millimeters": ("length", 0.001), "millimetres": ("length", 0.001),
    "feet": ("length", 0.3048), "foot": ("length", 0.3048),
    "inches": ("length", 0.0254), "inch": ("length", 0.0254),
    "kilometers": ("length", 1000.0), "kilometres": ("length", 1000.0),
    # keys are lower case: matching ignores case
    "kg": ("mass", 1.0), "kilograms": ("mass", 1.0), "kilogram": ("mass", 1.0),
    "g": ("mass", 0.001), "grams": ("mass", 0.001), "gram": ("mass", 0.001),
    "lbm": ("mass", 0.45359237), "slug": ("mass", 14.593903), "slugs": ("mass", 14.593903),
    "n": ("force", 1.0), "newtons": ("force", 1.0), "newton": ("force", 1.0),
    "kn": ("force", 1000.0), "kilonewtons": ("force", 1000.0),
    "lb": ("force", 4.4482216152605), "lbs": ("force", 4.4482216152605), "lbf": ("force", 4.4482216152605),
    "pounds": ("force", 4.4482216152605), "pound": ("force", 4.4482216152605),
    "kip": ("force", 4448.2216152605), "kips": ("force", 4448.2216152605),
    "°": ("angle", 1.0), "deg": ("angle", 1.0), "degrees": ("angle", 1.0), "degree": ("angle", 1.0),
    "rad": ("angle", 180.0 / 3.141592653589793), "radians": ("angle", 180.0 / 3.141592653589793),
    "n/m": ("force_per_length", 1.0), "kn/m": ("force_per_length", 1000.0),
    "lb/ft": ("force_per_length", 14.593903), "lb/in": ("force_per_length", 175.12683),
    "s": ("time", 1.0), "sec": ("time", 1.0), "seconds": ("time", 1.0), "second": ("time", 1.0),
    "ms": ("time", 0.001), "min": ("time", 60.0), "minutes": ("time", 60.0),
}
assert all(k == k.lower() for k in _TEXT_UNITS), "text unit keys must be lower case"
# Longest first so "m/s^2" wins over "m/s" and "mm" over "m".
_UNIT_ALTERNATIVES = "|".join(re.escape(u) for u in sorted(_TEXT_UNITS, key=len, reverse=True))
_QUANTITY = re.compile(rf"(\d+(?:\.\d+)?)\s*(?:({_UNIT_ALTERNATIVES})(?![A-Za-z0-9/^²]))?", re.IGNORECASE)


def find_quantities(text: str) -> tuple[list[tuple[Dimension, float]], list[float]]:
    """Find the quantities written in a problem.

    Returns (quantities, bare_numbers): quantities as (dimension, SI value) for
    every number followed by a known unit, and the numbers that had no unit.
    """
    quantities: list[tuple[Dimension, float]] = []
    bare: list[float] = []
    for number, unit in _QUANTITY.findall(text):
        value = float(number)
        if unit:
            dimension, factor = _TEXT_UNITS[unit.lower()]
            quantities.append((dimension, value * factor))
        else:
            bare.append(value)
    return quantities, bare
