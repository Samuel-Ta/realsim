"""Practice questions from formulas, and marking with a diagnosis.

A question starts from one of a formula's hand-worked examples: its numbers are varied (by round
factors, within physical bounds), one variable is chosen as the unknown, and the answer is
recomputed by the formula engine from the numbers as displayed, so the question is always
self-consistent. Nothing is stored: a question carries its formula, givens and unknown, and marking
recomputes the answer from those.

Marking converts the student's answer with its unit (the dimension must match), accepts any valid
root within 1%, and otherwise looks for the usual slips: a wrong power of ten, a given left
unconverted, a calculator in radians, the sign, a factor of 2, a square or square root.
"""

from __future__ import annotations

import math
import random
from dataclasses import asdict, dataclass, field

from formulas.core import Formula, FormulaError, fmt_value, given_si
from formulas.library import BY_ID, in_section
from formulas.solver import Given, solve_problem
from quantities.constants import CONSTANTS, DEFAULTS
from quantities.dimensions import UnitError, from_si, parse_unit, to_si
from quantities.vocabulary import QUANTITIES

FACTORS = (0.5, 0.6, 0.75, 0.8, 1.2, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0)
ANGLES_DEG = (10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70)
FRACTIONS_OF_C = (0.3, 0.5, 0.6, 0.8, 0.9, 0.95, 0.99)
# physical limits (SI) a varied value must respect
BOUNDS: dict[str, tuple[float, float]] = {
    "relative_permittivity": (1.0, 100.0),
    "refractive_index": (1.0, 3.0),
    "refractive_index_1": (1.0, 3.0),
    "refractive_index_2": (1.0, 3.0),
    "emissivity": (0.01, 1.0),
    "coefficient_of_restitution": (0.0, 1.0),
    "friction_coefficient": (0.0, 1.5),
    "efficiency": (0.01, 1.0),
    "efficiency_carnot": (0.01, 0.99),
    "power_factor": (0.05, 1.0),
    "lorentz_factor": (1.0, 100.0),
    "drag_coefficient": (0.05, 2.0),
    "temperature": (1.0, 1e9),
    "temperature_1": (1.0, 1e9),
    "temperature_2": (1.0, 1e9),
    "hot_temperature": (1.0, 1e9),
    "cold_temperature": (1.0, 1e9),
    "surface_temperature": (1.0, 1e9),
    "specific_heat": (100.0, 4500.0),
    "density": (0.05, 22_000.0),
    "gravitational_field": (0.3, 30.0),
    "sound_speed": (300.0, 6000.0),
    "current_gain": (10.0, 500.0),
}
TOL = 0.01


def round_sig(v: float, digits: int = 3) -> float:
    if v == 0 or not math.isfinite(v):
        return v
    return round(v, digits - 1 - math.floor(math.log10(abs(v))))


def _is_count(value: float, unit: str) -> bool:
    """A whole-number, dimensionless quantity (a harmonic, an order, a number of turns)."""
    return unit == "1" and float(value).is_integer() and 0 < abs(value) <= 10_000


@dataclass
class Question:
    formula: str
    section: str
    title: str
    target: str  # symbol
    target_name: str
    target_tex: str
    answer_unit: str
    givens: list[dict]
    prompt: str
    notes: list[str] = field(default_factory=list)
    constants: list[dict] = field(default_factory=list)
    hint_tex: str = ""  # the formula, shown only when the student asks for a hint

    def dump(self) -> dict:
        return asdict(self)


def _vary(f: Formula, sym: str, value: float, unit: str, rng: random.Random) -> float:
    q = f.quantity(sym)
    if value == 0:
        return 0.0
    if unit in ("deg", "°") and 0 < value < 90:
        return float(rng.choice(ANGLES_DEG))
    if unit == "c":
        return rng.choice(FRACTIONS_OF_C)
    if unit in ("°C", "°F") and q.absolute:
        return value + rng.choice((-20, -10, 10, 20, 30, 50))
    if _is_count(value, unit):
        return float(max(1, int(value) + rng.choice((-1, 0, 0, 1, 2)))) if abs(value) < 20 else float(int(round_sig(value * rng.choice((0.5, 2, 3)), 2)))
    new = round_sig(value * rng.choice(FACTORS), 2)
    lo, hi = BOUNDS.get(q.id, (-math.inf, math.inf))
    si = to_si(new, unit, q.dim, absolute=q.absolute)
    return new if lo <= si <= hi else value


def _degenerate(shown: dict[str, tuple[float, str]]) -> bool:
    """Two numbered partners (x_1 and x_2) with the same value and unit."""
    seen: dict[tuple[str, float, str], str] = {}
    for s, (v, u) in shown.items():
        base = s.rsplit("_", 1)[0] if s[-1:].isdigit() else None
        if base is None:
            continue
        if (base, v, u) in seen:
            return True
        seen[(base, v, u)] = s
    return False


def make_question(f: Formula, rng: random.Random, vary: bool = True) -> Question | None:
    """One self-consistent question from a formula, or None if it has no examples."""
    if not f.examples:
        return None
    for attempt in range(16):
        ex = rng.choice(f.examples)
        units = {s: u for s, (_, u) in ex.given.items()}
        units[ex.find] = ex.expect[1]
        change = vary and attempt < 12  # the last attempts use the example as written
        values = {s: (_vary(f, s, v, u, rng) if change else v, u) for s, (v, u) in ex.given.items()}
        try:
            known = given_si(f, values, ex.find)
            roots = f.solve(ex.find, known)
        except (FormulaError, UnitError, ValueError, ZeroDivisionError, OverflowError):
            continue
        if not roots:
            continue
        full = {**known, ex.find: roots[0].value}
        # the unknown: the example's own, or another variable (never a whole-number count, never an unstated default)
        candidates = [s for s in units if s != ex.find and not _is_count(values[s][0], values[s][1]) and values[s][0] != 0]
        target = ex.find if (not candidates or rng.random() < 0.5 or not change) else rng.choice(candidates)
        shown: dict[str, tuple[float, str]] = {}
        for s, u in units.items():
            if s == target:
                continue
            q = f.quantity(s)
            v = from_si(full[s], u, absolute=q.absolute)
            shown[s] = (float(round(v)) if s in values and _is_count(values[s][0], u) else round_sig(v, 3), u)
        try:
            answers = f.solve(target, given_si(f, shown, target))
        except (FormulaError, UnitError, ValueError, ZeroDivisionError, OverflowError):
            continue
        if not answers or not all(math.isfinite(a.value) for a in answers):
            continue
        if change and (answers[0].value == 0 or _degenerate(shown)):
            continue  # two paired values came out equal (R₁ = R₂, n₁ = n₂, u = v): not a useful question
        qt = f.quantity(target)
        givens = [
            {"symbol": s, "quantity": f.vars[s], "name": f.quantity(s).name, "tex": f.quantity(s).tex, "value": v, "unit": u}
            for s, (v, u) in shown.items()
        ]
        notes = [DEFAULTS[qid][2] for s, qid in f.vars.items() if qid in DEFAULTS and s not in shown and s != target]
        notes += list(f.assumptions) + [f"Valid when: {v}" for v in f.validity]
        parts = "; ".join(f"{g['name']} = {fmt_value(g['value'])}{'' if g['unit'] == '1' else ' ' + g['unit']}" for g in givens)
        prompt = f"{f.title}. " + (f"Given: {parts}. " if parts else "") + f"Find the {qt.name}."
        return Question(
            formula=f.id, section=f.section, title=f.title, target=target, target_name=qt.name, target_tex=qt.tex,
            answer_unit=units[target], givens=givens, prompt=prompt, notes=notes,
            constants=[{"symbol": c, "tex": CONSTANTS[c].tex, "name": CONSTANTS[c].name, "value": CONSTANTS[c].value, "unit": CONSTANTS[c].unit} for c in f.constants_used],
            hint_tex=f.tex,
        )
    return None


def generate(topic: str, count: int = 5, seed: int | None = None) -> list[Question]:
    """`count` questions from a section, chapter or branch, spread over its formulas."""
    rng = random.Random(seed)
    fs = [f for f in in_section(topic) if f.examples]
    if not fs:
        return []
    order: list[Formula] = []
    while len(order) < count:
        batch = fs[:]
        rng.shuffle(batch)
        order.extend(batch)
    out = []
    for f in order[:count]:
        q = make_question(f, rng)
        if q is not None:
            out.append(q)
    return out


# --- marking -------------------------------------------------------------------------------------


def _close(a: float, b: float, tol: float = TOL) -> bool:
    return abs(a - b) <= tol * abs(b) if b != 0 else abs(a) < 1e-9


def _answers(f: Formula, target: str, givens: dict[str, tuple[float, str]]) -> list[float]:
    return [r.value for r in f.solve(target, given_si(f, givens, target))]


def mark(formula: str, target: str, givens: list[dict], value: float, unit: str, reveal: bool = False, answer_unit: str = "") -> dict:
    """Mark an answer: correct or not, a diagnosis if not, and (on request) the worked solution."""
    f = BY_ID.get(formula)
    if f is None or target not in f.vars:
        raise FormulaError(f"unknown question: {formula!r} / {target!r}")
    shown = {str(g["symbol"]): (float(g["value"]), str(g.get("unit") or "1")) for g in givens}
    if any(s not in f.vars or s == target for s in shown):
        raise FormulaError("the question's givens don't belong to this formula")
    roots = _answers(f, target, shown)
    if not roots:
        raise FormulaError("this question has no valid answer")
    q = f.quantity(target)
    best = roots[0]
    out: dict = {"correct": False, "verdict": "wrong", "message": "", "hint": f.tex}

    def finish() -> dict:
        if reveal or out["correct"]:
            sol = solve_problem([f], [Given(f.vars[s], v, u) for s, (v, u) in shown.items()], f.vars[target])
            out["solution"] = sol.dump()
            # the answer in the unit the question asked for (the solution itself is in SI)
            shown_unit = q.unit
            try:
                if answer_unit and parse_unit(answer_unit).dim.same(q.dim):
                    shown_unit = answer_unit
            except UnitError:
                pass
            out["answer"] = {"value": from_si(best, shown_unit, absolute=q.absolute), "unit": shown_unit}
        return out

    unit = (unit or "").strip()
    if not unit and not q.dim.dimensionless:
        out.update(verdict="unit", message=f"Add a unit: the {q.name} is measured in {q.unit}.")
        return finish()
    try:
        sv = to_si(value, unit or "1", q.dim, absolute=q.absolute)
    except UnitError:
        try:
            parse_unit(unit)
            out.update(verdict="unit", message=f"“{unit}” measures a different kind of quantity. The {q.name} is measured in {q.unit}.")
        except UnitError:
            out.update(verdict="unit", message=f"RealSim doesn't know the unit “{unit}”. The {q.name} is measured in {q.unit}.")
        return finish()
    if any(_close(sv, r) for r in roots):
        out.update(correct=True, verdict="correct", message="Correct." + (" (This question has more than one valid answer; yours is one of them.)" if len(roots) > 1 else ""))
        return finish()

    # --- what went wrong?
    if best != 0 and _close(sv, -best):
        out.update(verdict="sign", message="Right size, wrong sign. Check the directions you took as positive.")
        return finish()
    if best != 0 and sv != 0 and sv / best > 0:
        k = round(math.log10(sv / best))
        if k != 0 and abs(k) <= 12 and _close(sv, best * 10**k):
            out.update(verdict="power_of_ten", message=f"The digits are right, but the answer is out by a factor of 10^{k}. Check your unit conversions and prefixes (cm → m, g → kg, kJ → J, µ, n …).")
            return finish()
    for s, (v, u) in shown.items():  # a given used as written, without converting to SI
        gq = f.quantity(s)
        unit_info = parse_unit(u)
        if unit_info.factor == 1 and unit_info.offset == 0:
            continue
        raw = dict(given_si(f, shown, target))
        raw[s] = v
        try:
            alt = [r.value for r in f.solve(target, raw)]
        except (FormulaError, ValueError, ZeroDivisionError, OverflowError):
            continue
        if any(_close(sv, a) for a in alt):
            if u in ("deg", "°"):
                msg = f"It looks like the {gq.name} ({fmt_value(v)}°) was used as if it were in radians. Check your calculator's angle mode."
            else:
                si = to_si(v, u, gq.dim, absolute=gq.absolute)
                msg = f"It looks like the {gq.name} wasn't converted: {fmt_value(v)} {u} = {fmt_value(si)} {gq.unit}."
            out.update(verdict="unconverted", message=msg)
            return finish()
    if best > 0 and sv > 0 and abs(best - 1) > 0.05:
        if _close(sv, best**2) or _close(sv, math.sqrt(best)):
            out.update(verdict="power", message="Check the powers in the formula: something needed squaring, or a square root, that didn't get it (or got it by mistake).")
            return finish()
    if best != 0 and (_close(sv, 2 * best) or _close(sv, best / 2)):
        out.update(verdict="factor_two", message="You're out by a factor of 2. Check any ½ or 2 in the formula.")
        return finish()
    out.update(message="Not yet. Start from the formula, rearrange it for what you need, then substitute values in SI units.")
    return finish()
