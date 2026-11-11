"""Formulas: equations with typed variables, solvable for any unknown.

A formula is written in SymPy syntax ("V = I*R"), its variables are mapped to quantities in the
shared vocabulary (so they have units, dimensions and sign rules), and it states its kind (law,
definition, model, approximation), assumptions and validity. Every formula is checked for
dimensional consistency and against its known-answer examples (see `verify`).
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from functools import cached_property
from typing import Literal

import numpy as np
import sympy as sp
from scipy.optimize import brentq

from quantities.constants import CONSTANTS, DEFAULTS
from quantities.dimensions import ONE, Dim, parse_unit, to_si
from quantities.vocabulary import QUANTITIES, Quantity

Kind = Literal["law", "definition", "model", "approximation", "empirical"]


class FormulaError(ValueError):
    pass


@dataclass(frozen=True)
class Example:
    """A known-answer test: given these values, the formula must give `expect` (within rel)."""

    given: dict[str, tuple[float, str]]  # symbol -> (value, unit)
    find: str  # symbol
    expect: tuple[float, str]
    rel: float = 2e-3
    source: str = "worked by hand"


@dataclass(frozen=True)
class Formula:
    id: str
    title: str
    equation: str  # "lhs = rhs", SymPy syntax; constants by their symbol (g, c, h, e, k_e ...)
    vars: dict[str, str]  # symbol -> quantity id
    section: str  # curriculum section id, e.g. "mechanics.kinematics.suvat"
    kind: Kind = "law"
    assumptions: tuple[str, ...] = ()
    validity: tuple[str, ...] = ()  # when it applies, in words
    requires: tuple[str, ...] = ()  # conditions checked on every solution, SymPy relations: "v < c"
    examples: tuple[Example, ...] = ()
    note: str = ""
    cues: tuple[str, ...] = ()  # regexes; when set, the problem's text must match one (e.g. "parallel")
    anti_cues: tuple[str, ...] = ()  # regexes that rule it out ("ignoring atmospheric pressure")
    also: tuple[str, ...] = ()  # other curriculum sections it belongs to

    @property
    def sections(self) -> tuple[str, ...]:
        return (self.section, *self.also)

    def cued(self, text: str | None) -> bool:
        if text is None:
            return True
        if any(re.search(c, text, re.I) for c in self.anti_cues):
            return False
        return not self.cues or any(re.search(c, text, re.I) for c in self.cues)

    # --- parsing ---------------------------------------------------------------------------
    @cached_property
    def symbols(self) -> dict[str, sp.Symbol]:
        out = {}
        for s, qid in self.vars.items():
            q = QUANTITIES.get(qid)
            if q is None:
                raise FormulaError(f"{self.id}: unknown quantity {qid!r}")
            out[s] = sp.Symbol(s, positive=q.sign == "+", real=True) if q.sign == "+" else sp.Symbol(s, real=True)
        return out

    @cached_property
    def constant_symbols(self) -> dict[str, sp.Symbol]:
        return {c: sp.Symbol(c, positive=True) for c in CONSTANTS if c not in self.vars}

    @cached_property
    def sides(self) -> tuple[sp.Expr, sp.Expr]:
        if self.equation.count("=") != 1:
            raise FormulaError(f"{self.id}: an equation needs exactly one '='")
        lhs, rhs = self.equation.split("=")
        local = {"pi": sp.pi, "E": sp.E, **self.constant_symbols, **self.symbols}  # variables win over everything
        try:
            left, right = sp.sympify(lhs, locals=local), sp.sympify(rhs, locals=local)
        except (sp.SympifyError, SyntaxError) as e:
            raise FormulaError(f"{self.id}: can't parse {self.equation!r}: {e}") from None
        free = {str(s) for s in (left.free_symbols | right.free_symbols)}
        unknown = free - set(self.vars) - set(CONSTANTS)
        if unknown:
            raise FormulaError(f"{self.id}: symbols {sorted(unknown)} are neither variables nor constants")
        return left, right

    @cached_property
    def expr(self) -> sp.Expr:
        left, right = self.sides
        return left - right

    @cached_property
    def constants_used(self) -> list[str]:
        return sorted(str(s) for s in self.expr.free_symbols if str(s) in CONSTANTS and str(s) not in self.vars)

    def quantity(self, sym: str) -> Quantity:
        return QUANTITIES[self.vars[sym]]

    def symbol_for(self, qid: str) -> str | None:
        for s, q in self.vars.items():
            if q == qid:
                return s
        return None

    @cached_property
    def tex(self) -> str:
        left, right = self.sides
        return f"{_latex(left, self)} = {_latex(right, self)}"

    # --- dimensions -------------------------------------------------------------------------
    def dimension_check(self) -> tuple[bool, str]:
        dims = {self.symbols[s]: self.quantity(s).dim for s in self.vars}
        dims.update({self.constant_symbols[c]: CONSTANTS[c].dim for c in self.constant_symbols})
        try:
            dl = _dim(self.sides[0], dims)
            dr = _dim(self.sides[1], dims)
        except FormulaError as e:
            return False, str(e)
        if dl is None or dr is None or dl.same(dr):
            return True, f"both sides {dl if dl is not None else dr}"
        return False, f"left side is {dl}, right side is {dr}"

    # --- solving ----------------------------------------------------------------------------
    @cached_property
    def _solutions(self) -> dict[str, list[sp.Expr]]:
        return {}

    def rearranged(self, target: str) -> list[sp.Expr]:
        """The equation solved symbolically for `target` (cached); [] if SymPy can't."""
        if target not in self._solutions:
            try:
                sols = sp.solve(self.expr, self.symbols[target], dict=False)
            except (NotImplementedError, ValueError):
                sols = []
            self._solutions[target] = [s for s in sols if not s.has(sp.I)] if sols else []
        return self._solutions[target]

    def solve(self, target: str, known: dict[str, float]) -> list[Root]:
        """Every physically valid value of `target` given SI values of the other variables."""
        missing = [s for s in self.vars if s != target and s not in known]
        if missing:
            raise FormulaError(f"{self.id}: to find {target} it also needs {missing}")
        subs = {self.symbols[s]: sp.Float(v, 17) for s, v in known.items() if s in self.vars and s != target}
        subs.update({self.constant_symbols[c]: sp.Float(CONSTANTS[c].value, 17) for c in self.constants_used})
        roots: list[Root] = []
        for sol in self.rearranged(target):
            val = sol.subs(subs)
            try:
                c = complex(val.evalf(17))
            except (TypeError, ValueError):
                continue
            if abs(c.imag) > 1e-9 * max(1.0, abs(c.real)) or not math.isfinite(c.real):
                continue
            roots.append(Root(c.real, "exact", sol))
        if not roots:  # SymPy found no closed form: bracket a root numerically
            roots = [Root(x, "numerical", None) for x in self._numeric(target, subs)]
        out = []
        q = self.quantity(target)
        for r in roots:
            if q.sign == "+" and r.value <= 0:
                continue
            if q.sign == "+0" and r.value < -1e-12 * max(1.0, abs(r.value)):
                continue
            if not self._requires_ok({**known, target: r.value}):
                continue
            if all(abs(r.value - o.value) > 1e-9 * max(1.0, abs(o.value)) for o in out):
                out.append(r)
        # the non-negative roots first, smallest first (the first moment something happens), then the negatives
        out.sort(key=lambda r: (r.value < 0, abs(r.value)))
        return out

    def _numeric(self, target: str, subs: dict) -> list[float]:
        f = sp.lambdify(self.symbols[target], self.expr.subs(subs), "math")
        q = self.quantity(target)
        grids = [np.logspace(-30, 30, 2401)]
        if q.sign == "any":
            grids.append(-np.logspace(-30, 30, 2401)[::-1])
        found = []
        for xs in grids:
            prev_x, prev_y = None, None
            for x in xs:
                try:
                    y = float(f(float(x)))
                except (ValueError, ZeroDivisionError, OverflowError):
                    prev_x = None
                    continue
                if not math.isfinite(y):
                    prev_x = None
                    continue
                if prev_x is not None and prev_y * y < 0:
                    try:
                        found.append(brentq(lambda z: float(f(z)), prev_x, x, xtol=1e-300, rtol=1e-14, maxiter=500))
                    except (ValueError, ZeroDivisionError):
                        pass
                prev_x, prev_y = x, y
        return found

    def _requires_ok(self, values: dict[str, float]) -> bool:
        local = {**self.constant_symbols, **self.symbols}
        subs = {self.symbols[s]: v for s, v in values.items() if s in self.symbols}
        subs.update({self.constant_symbols[c]: CONSTANTS[c].value for c in self.constant_symbols})
        for cond in self.requires:
            rel = sp.sympify(cond, locals=local).subs(subs)
            if rel not in (sp.true, True):
                return False
        return True

    def residual(self, values: dict[str, float]) -> float:
        """|lhs − rhs| relative to the larger side: the back-substitution check."""
        subs = {self.symbols[s]: v for s, v in values.items() if s in self.symbols}
        subs.update({self.constant_symbols[c]: CONSTANTS[c].value for c in self.constant_symbols})
        left, right = (float(side.subs(subs).evalf(17)) for side in self.sides)
        return abs(left - right) / max(abs(left), abs(right), 1e-300)


@dataclass
class Root:
    value: float
    method: Literal["exact", "numerical"]
    expression: sp.Expr | None


# --- dimensions of expressions --------------------------------------------------------------

_DIMLESS_FUNCS = (sp.sin, sp.cos, sp.tan, sp.asin, sp.acos, sp.atan, sp.exp, sp.log, sp.sinh, sp.cosh, sp.tanh, sp.acosh, sp.asinh, sp.atanh, sp.cot, sp.sec, sp.csc)


def _dim(e: sp.Expr, dims: dict) -> Dim | None:
    """The dimension of an expression; None for a pure number (which takes any dimension when added to 0)."""
    if e.is_Number or e in (sp.pi, sp.E):
        return ONE
    if e.is_Symbol:
        return dims.get(e, ONE)
    if e.is_Add:
        ds = [_dim(a, dims) for a in e.args]
        ref = ds[0]
        for a, d in zip(e.args[1:], ds[1:]):
            if not d.same(ref):
                raise FormulaError(f"adding {ref} to {d} ({sp.sstr(e.args[0])} + {sp.sstr(a)})")
        return ref
    if e.is_Mul:
        out = ONE
        for a in e.args:
            out = out * _dim(a, dims)
        return out
    if e.is_Pow:
        base, ex = e.args
        if not _dim(ex, dims).dimensionless:
            raise FormulaError(f"exponent {sp.sstr(ex)} has a dimension")
        if ex.is_Number:
            return _dim(base, dims) ** float(ex)
        if not _dim(base, dims).dimensionless:
            raise FormulaError(f"{sp.sstr(base)} is raised to a symbolic power but has a dimension")
        return ONE
    if isinstance(e, _DIMLESS_FUNCS) or e.func in _DIMLESS_FUNCS:
        for a in e.args:
            if not _dim(a, dims).dimensionless:
                raise FormulaError(f"{e.func.__name__} of {sp.sstr(a)}, which has a dimension")
        return ONE
    if e.func == sp.Abs:
        return _dim(e.args[0], dims)
    raise FormulaError(f"can't work out the dimension of {sp.sstr(e)}")


# --- display ----------------------------------------------------------------------------------


def _symbol_tex(f: Formula) -> dict[sp.Symbol, str]:
    names = {f.symbols[s]: f.quantity(s).tex for s in f.vars}
    names.update({f.constant_symbols[c]: CONSTANTS[c].tex for c in f.constant_symbols})
    return names


def _latex(e: sp.Expr, f: Formula) -> str:
    return sp.latex(e, symbol_names=_symbol_tex(f))


def fmt_value(v: float, digits: int = 4) -> str:
    """`digits` significant figures; scientific notation outside 0.001–100000."""
    if v == 0 or not math.isfinite(v):
        return "0" if v == 0 else str(v)
    a = abs(v)
    if 1e-3 <= a < 1e5:
        s = f"{v:.{max(0, digits - 1 - math.floor(math.log10(a)))}f}"
        return s.rstrip("0").rstrip(".") if "." in s else s
    m, ex = f"{v:.{digits - 1}e}".split("e")
    return f"{m.rstrip('0').rstrip('.')} × 10^{int(ex)}"


def fmt_tex(v: float, digits: int = 4) -> str:
    s = fmt_value(v, digits)
    if "×" in s:
        m, ex = s.split(" × 10^")
        return rf"{m} \times 10^{{{ex}}}"
    return s


def unit_tex(unit: str) -> str:
    if unit in ("1", ""):
        return ""
    u = unit.replace("Ω", r"\Omega").replace("µ", r"\mu ")
    u = u.replace(" ", r"\,").replace("^", "^")
    return rf"\,\mathrm{{{u}}}"


def given_si(f: Formula, given: dict[str, tuple[float, str]], target: str | None = None) -> dict[str, float]:
    """SI values of the given symbols, plus standard defaults (g, speed of sound) for any not given."""
    out = {}
    for s, (v, unit) in given.items():
        if s not in f.vars:
            raise FormulaError(f"{f.id}: example gives {s!r}, which isn't one of its variables")
        q = f.quantity(s)
        out[s] = to_si(v, unit, q.dim, absolute=q.absolute)
    for s, qid in f.vars.items():
        if s not in out and s != target and qid in DEFAULTS:
            v, unit, _ = DEFAULTS[qid]
            out[s] = to_si(v, unit, QUANTITIES[qid].dim)
    return out


@dataclass
class Verification:
    formula: str
    ok: bool
    dimension_ok: bool
    dimension_detail: str
    examples: list[dict] = field(default_factory=list)


def verify(f: Formula) -> Verification:
    """Dimensional consistency, then every known-answer example (also run by the test suite)."""
    dim_ok, detail = f.dimension_check()
    results = []
    ok = dim_ok
    for ex in f.examples:
        try:
            known = given_si(f, ex.given, ex.find)
            q = f.quantity(ex.find)
            want = to_si(ex.expect[0], ex.expect[1], q.dim, absolute=q.absolute)
            roots = f.solve(ex.find, known)
            got = [r.value for r in roots]
            hit = any(abs(g - want) <= ex.rel * max(abs(want), 1e-300) for g in got)
            results.append({"find": ex.find, "want": want, "got": got, "ok": hit, "source": ex.source})
            ok = ok and hit
        except Exception as e:  # a broken formula must show as failing, not crash the dashboard
            results.append({"find": ex.find, "error": str(e), "ok": False})
            ok = False
    return Verification(f.id, ok, dim_ok, detail, results)


def parse_unit_dim(unit: str) -> Dim:
    return parse_unit(unit).dim
