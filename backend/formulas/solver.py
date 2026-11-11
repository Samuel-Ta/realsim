"""Solving a problem from its known quantities: chain formulas until the unknown is found.

Works on quantity ids (the shared vocabulary), within one set of formulas (a chapter or section),
so a chain can't wander into a topic whose assumptions don't apply. Each step uses a formula that
has exactly one unknown left; steps that don't lead to the target are dropped. Every value found is
substituted back into every formula used (the residual check), and each formula's stated
conditions are checked on the final values.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import sympy as sp

from quantities.constants import CONSTANTS, DEFAULTS
from quantities.dimensions import to_si
from quantities.vocabulary import QUANTITIES

from .core import Formula, FormulaError, _latex, fmt_tex, fmt_value, unit_tex


@dataclass
class Given:
    quantity: str  # quantity id
    value: float
    unit: str

    def si(self) -> float:
        q = QUANTITIES[self.quantity]
        return to_si(self.value, self.unit, q.dim, absolute=q.absolute)


@dataclass
class SolveStep:
    formula: str
    title: str
    kind: str
    finds: str  # quantity id
    equation_tex: str
    rearranged_tex: str
    substituted_tex: str
    value: float
    unit: str
    method: str  # "exact" (symbolic rearrangement) or "numerical" (bracketed root)
    alternatives: list[float] = field(default_factory=list)  # other valid roots, reported, not used


@dataclass
class Solution:
    ok: bool
    target: str
    value: float | None
    unit: str
    steps: list[SolveStep]
    givens: list[dict]
    constants: list[dict]
    assumptions: list[str]
    validity: list[str]
    checks: list[dict]
    message: str = ""
    unused: list[str] = field(default_factory=list)

    def dump(self) -> dict:
        return {
            "ok": self.ok, "target": self.target, "value": self.value, "unit": self.unit, "message": self.message,
            "target_name": QUANTITIES[self.target].name, "target_tex": QUANTITIES[self.target].tex,
            "value_text": fmt_value(self.value) if self.value is not None else None,
            "steps": [s.__dict__ for s in self.steps], "givens": self.givens, "constants": self.constants,
            "assumptions": self.assumptions, "validity": self.validity, "checks": self.checks, "unused": self.unused,
        }


def solve_problem(formulas: list[Formula], givens: list[Given], target: str, text: str | None = None, max_steps: int = 12) -> Solution:
    """`text` is the problem as written: formulas with cues (series, parallel, elastic ...) need it to match."""
    if target not in QUANTITIES:
        raise FormulaError(f"unknown quantity {target!r}")
    known: dict[str, float] = {}
    given_rows = []
    for g in givens:
        q = QUANTITIES[g.quantity]
        known[g.quantity] = g.si()
        given_rows.append({"quantity": g.quantity, "name": q.name, "tex": q.tex, "value": g.value, "unit": g.unit, "si": known[g.quantity], "si_unit": q.unit})
    unit = QUANTITIES[target].unit
    formulas = [f for f in formulas if f.cued(text)]
    # standard values the problem may leave unstated (never for the quantity being found)
    defaults_used: list[str] = []
    for qid, (v, u, note) in DEFAULTS.items():
        if qid not in known and qid != target and any(qid in f.vars.values() for f in formulas):
            known[qid] = to_si(v, u, QUANTITIES[qid].dim)
            defaults_used.append(qid)
    if target in known and target not in defaults_used:
        return Solution(False, target, None, unit, [], given_rows, [], [], [], [], "the problem already gives this quantity")

    steps: list[SolveStep] = []
    produced_by: dict[str, tuple[Formula, list[str]]] = {}
    for _ in range(max_steps):
        progress = False
        # prefer formulas that give the target, then the most specific: the one using the most known quantities
        # (three resistors in series must use all three); defaults count less than stated values
        def rank(f: Formula):
            stated = sum(1 for q in set(f.vars.values()) if q in known and q not in defaults_used)
            return (target not in f.vars.values(), -stated, len(f.vars))

        order = sorted(formulas, key=rank)
        for f in order:
            unknown = [qid for qid in set(f.vars.values()) if qid not in known]
            if len(unknown) != 1:
                continue
            qid = unknown[0]
            sym = f.symbol_for(qid)
            inputs = {s: known[q] for s, q in f.vars.items() if s != sym}
            try:
                roots = f.solve(sym, inputs)
            except FormulaError:
                continue
            if not roots:
                continue
            r = roots[0]
            known[qid] = r.value
            produced_by[qid] = (f, [q for s, q in f.vars.items() if s != sym])
            steps.append(_step(f, sym, qid, r, inputs, [x.value for x in roots[1:]]))
            progress = True
            if qid == target:
                break
        if target in known or not progress:
            break

    if target not in known:
        missing = _what_is_missing(formulas, known, target)
        return Solution(False, target, None, unit, [], given_rows, [], [], [], [], f"not enough information: {missing}")

    # keep only the steps the answer depends on
    needed: set[str] = set()
    stack = [target]
    while stack:
        q = stack.pop()
        if q in produced_by and q not in needed:
            needed.add(q)
            stack.extend(produced_by[q][1])
    steps = [s for s in steps if s.finds in needed]
    used = [produced_by[s.finds][0] for s in steps]

    checks = []
    values_by_q = known
    for f in used:
        vals = {s: values_by_q[q] for s, q in f.vars.items()}
        res = f.residual(vals)
        checks.append({"name": f"substituted back into {f.title}", "ok": res < 1e-9, "value": res, "tolerance": 1e-9})
        if f.requires:
            ok = f._requires_ok(vals)
            checks.append({"name": f"conditions of {f.title}: {', '.join(f.requires)}", "ok": ok, "value": 0.0 if ok else 1.0, "tolerance": 0.0})
        dim_ok, detail = f.dimension_check()
        checks.append({"name": f"dimensions of {f.title}", "ok": dim_ok, "value": 0.0 if dim_ok else 1.0, "tolerance": 0.0, "detail": detail})
    consts = sorted({c for f in used for c in f.constants_used})
    givens_used = {q for f in used for q in f.vars.values()}
    defaults = [DEFAULTS[q][2] for q in defaults_used if q in givens_used]
    return Solution(
        ok=all(c["ok"] for c in checks),
        target=target,
        value=known[target],
        unit=unit,
        steps=steps,
        givens=given_rows,
        constants=[{"symbol": c, "tex": CONSTANTS[c].tex, "name": CONSTANTS[c].name, "value": CONSTANTS[c].value, "unit": CONSTANTS[c].unit, "note": CONSTANTS[c].note} for c in consts],
        assumptions=_unique([*defaults, *(a for f in used for a in f.assumptions)]),
        validity=_unique(v for f in used for v in f.validity),
        checks=checks,
        unused=[g["quantity"] for g in given_rows if g["quantity"] not in givens_used],
    )


def _step(f: Formula, sym: str, qid: str, root, inputs: dict[str, float], others: list[float]) -> SolveStep:
    q = QUANTITIES[qid]
    left = _latex(f.symbols[sym], f)
    if root.expression is not None:
        rearranged = f"{left} = {_latex(root.expression, f)}"
        names = {}
        for s, v in inputs.items():
            unit_q = f.quantity(s).unit
            names[f.symbols[s]] = f"({fmt_tex(v)}{unit_tex(unit_q)})" if unit_q not in ("1", "") else f"{fmt_tex(v)}"
        for c in f.constants_used:
            names[f.constant_symbols[c]] = f"({fmt_tex(CONSTANTS[c].value)}{unit_tex(CONSTANTS[c].unit)})"
        try:
            body = sp.latex(root.expression, symbol_names=names, mul_symbol="times")
        except Exception:  # display only; the value never depends on it
            body = ""
        substituted = f"{left} = {body} = {fmt_tex(root.value)}{unit_tex(q.unit)}" if body else f"{left} = {fmt_tex(root.value)}{unit_tex(q.unit)}"
    else:
        rearranged = f"\\text{{solved numerically for }} {left}"
        substituted = f"{left} = {fmt_tex(root.value)}{unit_tex(q.unit)}"
    return SolveStep(f.id, f.title, f.kind, qid, f.tex, rearranged, substituted, root.value, q.unit, root.method, others)


def _what_is_missing(formulas: list[Formula], known: dict[str, float], target: str) -> str:
    best = None
    for f in formulas:
        if target not in f.vars.values():
            continue
        missing = sorted(QUANTITIES[q].name for q in set(f.vars.values()) if q not in known and q != target)
        if best is None or len(missing) < len(best[1]):
            best = (f, missing)
    if best is None:
        return f"no formula in this topic gives the {QUANTITIES[target].name}"
    return f"{best[0].title} would give the {QUANTITIES[target].name}, but it also needs the {', '.join(best[1])}"


def _unique(items) -> list[str]:
    seen: list[str] = []
    for x in items:
        if x not in seen:
            seen.append(x)
    return seen
