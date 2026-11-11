"""A compact way to write formulas: F(id, title, equation, "sym:quantity ...", section, ex=["a=1 m; b=2 s -> c=3 m/s"]).

Examples are known-answer tests worked by hand: "given; given -> find=expected unit". Units may
contain spaces ("kg m/s"); values may use exponents ("6.63e-34").
"""

import re

from ..core import Example, Formula

_ITEM = re.compile(r"^\s*(\w+)\s*=\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(.*?)\s*$")


def _item(text: str) -> tuple[str, float, str]:
    m = _ITEM.match(text)
    if not m:
        raise ValueError(f"can't read example item {text!r}")
    return m.group(1), float(m.group(2)), m.group(3) or "1"


def ex(spec: str, rel: float = 2e-3, source: str = "worked by hand") -> Example:
    given_part, _, want = spec.partition("->")
    given = {}
    for item in filter(str.strip, given_part.split(";")):
        s, v, u = _item(item)
        given[s] = (v, u)
    s, v, u = _item(want)
    return Example(given, s, (v, u), rel, source)


def F(
    id: str,
    title: str,
    equation: str,
    vars: str,
    section: str,
    kind: str = "law",
    assume: tuple[str, ...] | list[str] = (),
    valid: tuple[str, ...] | list[str] = (),
    requires: tuple[str, ...] | list[str] = (),
    examples: list = (),
    note: str = "",
    cues: tuple[str, ...] | list[str] = (),
    also: tuple[str, ...] | list[str] = (),
    anti: tuple[str, ...] | list[str] = (),
) -> Formula:
    mapping = dict(pair.split(":") for pair in vars.split())
    exs = tuple(e if not isinstance(e, str) else ex(e) for e in examples)
    return Formula(id, title, equation, mapping, section, kind, tuple(assume), tuple(valid), tuple(requires), exs, note, tuple(cues), tuple(anti), tuple(also))
