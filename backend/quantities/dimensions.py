"""Dimensions and units, shared by every physics engine.

A dimension is a vector of exponents over the seven SI base quantities (M, L, T, I, Θ, N, J).
A unit is a factor to SI plus a dimension (plus an offset for °C and °F, which only apply to
absolute temperatures). Compound units are parsed: "kg/m^3", "J/(kg·K)", "m s^-2", "N·m", "W/m²".
"""

import math
import re
from dataclasses import dataclass

BASE = ("M", "L", "T", "I", "Θ", "N", "J")


@dataclass(frozen=True)
class Dim:
    e: tuple[float, ...] = (0, 0, 0, 0, 0, 0, 0)

    def __mul__(self, o: "Dim") -> "Dim":
        return Dim(tuple(a + b for a, b in zip(self.e, o.e)))

    def __truediv__(self, o: "Dim") -> "Dim":
        return Dim(tuple(a - b for a, b in zip(self.e, o.e)))

    def __pow__(self, k: float) -> "Dim":
        return Dim(tuple(a * k for a in self.e))

    @property
    def dimensionless(self) -> bool:
        return all(abs(a) < 1e-12 for a in self.e)

    def same(self, o: "Dim") -> bool:
        return all(abs(a - b) < 1e-9 for a, b in zip(self.e, o.e))

    def __str__(self) -> str:
        parts = [f"{b}{'' if x == 1 else ('^' + (str(int(x)) if float(x).is_integer() else str(x)))}" for b, x in zip(BASE, self.e) if abs(x) > 1e-12]
        return "·".join(parts) or "1"


def _d(M=0, L=0, T=0, I=0, Th=0, N=0, J=0) -> Dim:  # noqa: E741
    return Dim((M, L, T, I, Th, N, J))


ONE = _d()
MASS, LENGTH, TIME, CURRENT, TEMPERATURE, AMOUNT = _d(M=1), _d(L=1), _d(T=1), _d(I=1), _d(Th=1), _d(N=1)
FORCE = _d(M=1, L=1, T=-2)
ENERGY = _d(M=1, L=2, T=-2)
POWER = _d(M=1, L=2, T=-3)
CHARGE = _d(T=1, I=1)
VOLTAGE = _d(M=1, L=2, T=-3, I=-1)


@dataclass(frozen=True)
class Unit:
    factor: float
    dim: Dim
    offset: float = 0.0  # added after scaling, for absolute temperatures (°C, °F)


# Atomic units. Prefixable ones take SI prefixes (km, mA, µF, MeV ...).
_ATOMS: dict[str, tuple[Unit, bool]] = {
    # base
    "m": (Unit(1, LENGTH), True),
    "g": (Unit(1e-3, MASS), True),
    "s": (Unit(1, TIME), True),
    "A": (Unit(1, CURRENT), True),
    "K": (Unit(1, TEMPERATURE), True),
    "mol": (Unit(1, AMOUNT), True),
    "cd": (Unit(1, _d(J=1)), False),
    # derived SI
    "N": (Unit(1, FORCE), True),
    "J": (Unit(1, ENERGY), True),
    "W": (Unit(1, POWER), True),
    "Pa": (Unit(1, _d(M=1, L=-1, T=-2)), True),
    "Hz": (Unit(1, _d(T=-1)), True),
    "C": (Unit(1, CHARGE), True),
    "V": (Unit(1, VOLTAGE), True),
    "Ω": (Unit(1, _d(M=1, L=2, T=-3, I=-2)), True),
    "ohm": (Unit(1, _d(M=1, L=2, T=-3, I=-2)), True),
    "S": (Unit(1, _d(M=-1, L=-2, T=3, I=2)), True),
    "F": (Unit(1, _d(M=-1, L=-2, T=4, I=2)), True),
    "H": (Unit(1, _d(M=1, L=2, T=-2, I=-2)), True),
    "T": (Unit(1, _d(M=1, T=-2, I=-1)), True),
    "Wb": (Unit(1, _d(M=1, L=2, T=-2, I=-1)), True),
    "Bq": (Unit(1, _d(T=-1)), True),
    "Gy": (Unit(1, _d(L=2, T=-2)), True),
    "Sv": (Unit(1, _d(L=2, T=-2)), True),
    "L": (Unit(1e-3, _d(L=3)), True),
    "l": (Unit(1e-3, _d(L=3)), True),
    "eV": (Unit(1.602176634e-19, ENERGY), True),
    "t": (Unit(1000, MASS), False),  # tonne
    "u": (Unit(1.66053906660e-27, MASS), False),  # atomic mass unit
    "Da": (Unit(1.66053906660e-27, MASS), False),
    # angles (dimensionless, radians are SI)
    "rad": (Unit(1, ONE), False),
    "deg": (Unit(math.pi / 180, ONE), False),
    "°": (Unit(math.pi / 180, ONE), False),
    "rev": (Unit(2 * math.pi, ONE), False),
    "sr": (Unit(1, ONE), False),
    # time
    "min": (Unit(60, TIME), False),
    "h": (Unit(3600, TIME), False),
    "hr": (Unit(3600, TIME), False),
    "day": (Unit(86400, TIME), False),
    "yr": (Unit(3.15576e7, TIME), False),  # Julian year
    "year": (Unit(3.15576e7, TIME), False),
    # other common units
    "Å": (Unit(1e-10, LENGTH), False),
    "AU": (Unit(1.495978707e11, LENGTH), False),
    "ly": (Unit(9.4607304725808e15, LENGTH), False),
    "pc": (Unit(3.0856775814913673e16, LENGTH), True),
    "in": (Unit(0.0254, LENGTH), False),
    "ft": (Unit(0.3048, LENGTH), False),
    "yd": (Unit(0.9144, LENGTH), False),
    "mi": (Unit(1609.344, LENGTH), False),
    "lb": (Unit(4.4482216152605, FORCE), False),  # pound-force (statics convention)
    "lbf": (Unit(4.4482216152605, FORCE), False),
    "lbm": (Unit(0.45359237, MASS), False),
    "atm": (Unit(101325, _d(M=1, L=-1, T=-2)), False),
    "bar": (Unit(1e5, _d(M=1, L=-1, T=-2)), True),
    "mmHg": (Unit(133.322387415, _d(M=1, L=-1, T=-2)), False),
    "psi": (Unit(6894.757293168, _d(M=1, L=-1, T=-2)), False),
    "cal": (Unit(4.184, ENERGY), True),
    "Wh": (Unit(3600, ENERGY), True),
    "hp": (Unit(745.69987158227, POWER), False),
    "G": (Unit(1e-4, _d(M=1, T=-2, I=-1)), False),  # gauss
    "Ci": (Unit(3.7e10, _d(T=-1)), False),
    "rpm": (Unit(2 * math.pi / 60, _d(T=-1)), False),  # angular speed
    "c": (Unit(299792458.0, _d(L=1, T=-1)), False),  # speed as a fraction of c ("0.6 c")
    "%": (Unit(0.01, ONE), False),
    "dB": (Unit(1, ONE), False),
    "°C": (Unit(1, TEMPERATURE), False),  # inside a compound unit (J/(kg °C)) it is a temperature step
    "°F": (Unit(5 / 9, TEMPERATURE), False),
    "1": (Unit(1, ONE), False),
}
# absolute temperatures
_TEMPS = {"°C": Unit(1, TEMPERATURE, 273.15), "degC": Unit(1, TEMPERATURE, 273.15), "C°": Unit(1, TEMPERATURE, 273.15), "°F": Unit(5 / 9, TEMPERATURE, 255.3722222222222), "degF": Unit(5 / 9, TEMPERATURE, 255.3722222222222)}

_PREFIX = {"Y": 1e24, "Z": 1e21, "E": 1e18, "P": 1e15, "T": 1e12, "G": 1e9, "M": 1e6, "k": 1e3, "h": 1e2, "da": 1e1, "d": 1e-1, "c": 1e-2, "m": 1e-3, "µ": 1e-6, "μ": 1e-6, "u": 1e-6, "n": 1e-9, "p": 1e-12, "f": 1e-15, "a": 1e-18}

_ALIASES = {"sec": "s", "secs": "s", "seconds": "s", "second": "s", "meter": "m", "metre": "m", "meters": "m", "metres": "m", "kilogram": "kg", "kilograms": "kg", "kmph": "km/h", "kph": "km/h", "mph": "mi/h", "ohms": "Ω", "Ohm": "Ω", "kohm": "kΩ", "Mohm": "MΩ", "liter": "L", "litre": "L", "degrees": "deg", "degree": "deg", "radians": "rad", "volts": "V", "amps": "A", "amp": "A", "watts": "W", "joules": "J", "newtons": "N", "hertz": "Hz", "tesla": "T", "kelvin": "K", "celsius": "°C", "ºC": "°C", "℃": "°C", "℉": "°F"}


class UnitError(ValueError):
    pass


def _atom(sym: str) -> Unit:
    if sym in _ATOMS:
        return _ATOMS[sym][0]
    for p in sorted(_PREFIX, key=len, reverse=True):
        if sym.startswith(p) and len(sym) > len(p):
            base = sym[len(p):]
            if base in _ATOMS and _ATOMS[base][1]:
                u = _ATOMS[base][0]
                return Unit(u.factor * _PREFIX[p], u.dim)
    raise UnitError(f"unknown unit {sym!r}")


_SUP = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹⁻", "0123456789-")
_TOKEN = re.compile(r"\s*(\(|\)|/|\*|·|⋅|\^-?\d+(?:\.\d+)?|[A-Za-zµμΩÅ°%][A-Za-zµμΩÅ°%]*|1)\s*")


def parse_unit(text: str) -> Unit:
    """'kg/m^3' -> Unit(1, M L^-3). Juxtaposition and · or * multiply; / divides the next factor or group."""
    t = (text or "").strip()
    t = _ALIASES.get(t, t)
    if t in ("", "-", "dimensionless", "unitless"):
        return Unit(1, ONE)
    if t in _TEMPS:
        return _TEMPS[t]
    t = t.translate(_SUP).replace("²", "^2").replace("³", "^3")
    t = re.sub(r"(?<=[A-Za-zΩµμÅ])(-?\d+)\b", r"^\1", t)  # m2 -> m^2, s-2 -> s^-2
    tokens: list[str] = []
    pos = 0
    while pos < len(t):
        m = _TOKEN.match(t, pos)
        if not m:
            raise UnitError(f"can't read the unit {text!r}")
        tokens.append(m.group(1))
        pos = m.end()

    def group(i: int) -> tuple[Unit, int]:
        factor, dim = 1.0, ONE
        divide = False
        while i < len(tokens) and tokens[i] != ")":
            tok = tokens[i]
            if tok == "/":
                divide = True
                i += 1
                continue
            if tok in ("*", "·", "⋅"):
                i += 1
                continue
            if tok == "(":
                u, i = group(i + 1)
                i += 1  # the ')'
            elif tok.startswith("^"):
                raise UnitError(f"misplaced exponent in {text!r}")
            else:
                u = _atom(_ALIASES.get(tok, tok))
                i += 1
            if i < len(tokens) and tokens[i].startswith("^"):
                k = float(tokens[i][1:])
                u = Unit(u.factor**k, u.dim**k)
                i += 1
            if divide:
                factor, dim = factor / u.factor, dim / u.dim
                divide = False  # "/" applies to the next factor; use brackets for more: J/(kg·K)
            else:
                factor, dim = factor * u.factor, dim * u.dim
        return Unit(factor, dim), i

    u, i = group(0)
    if i != len(tokens):
        raise UnitError(f"unbalanced brackets in {text!r}")
    return u


def to_si(value: float, unit: str, expected: Dim | None = None, absolute: bool = True) -> float:
    """Convert to SI, checking the dimension. Offsets (°C, °F) apply only to absolute temperatures."""
    u = parse_unit(unit)
    if expected is not None and not u.dim.same(expected):
        raise UnitError(f"{unit!r} is {u.dim}, but {expected} was expected")
    return value * u.factor + (u.offset if absolute else 0.0)


def from_si(value: float, unit: str, absolute: bool = True) -> float:
    u = parse_unit(unit)
    return (value - (u.offset if absolute else 0.0)) / u.factor
