"""DC circuits: any resistor network with cells, solved by modified nodal analysis (Kirchhoff's laws).

Unknowns: every node voltage (one node is ground, 0 V) and the current through every cell. Each cell
is an ideal emf in series with its internal resistance. The linear system G·x = b is solved with
NumPy; then every junction is checked for conservation of current (KCL), every loop for the sum of
voltages (KVL), the power the cells supply against the power dissipated, and the currents against a
second, independent method (series–parallel formulas, or mesh analysis for the two-cell circuit).
"""

import math
from dataclasses import dataclass
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field

from .base import Engine, Slider
from .figure import Animation, Axes, Circle, Component, Figure, FigureCheck, Line, Readout, Text

Topology = Literal["series", "parallel", "series_parallel", "two_loop"]


class CircuitParams(BaseModel):
    topology: Topology = "series_parallel"
    emf_1: float = Field(12.0, ge=0, le=1000)
    emf_2: float = Field(6.0, ge=0, le=1000)  # the second cell (two-loop circuit only)
    internal_resistance: float = Field(0.5, ge=0, le=100)
    r_1: float = Field(4.0, gt=0, le=1e6)
    r_2: float = Field(6.0, gt=0, le=1e6)
    r_3: float = Field(3.0, gt=0, le=1e6)


@dataclass
class Part:
    id: str
    type: str  # "resistor" or "cell"
    a: str  # node at end a
    b: str  # node at end b (for a cell: the + terminal)
    value: float  # Ω, or V for a cell
    pa: tuple[float, float]  # drawing points
    pb: tuple[float, float]
    label: str


def _netlist(p: CircuitParams) -> tuple[list[Part], list[list[tuple[float, float]]], list[list[str]]]:
    """Parts, wires (polylines, drawing only) and independent loops (as part ids, in order) for a topology."""
    r = p.internal_resistance
    parts: list[Part] = []
    if p.topology == "series":
        parts = [
            Part("E1", "cell", "g", "c1", p.emf_1, (0, 0.6), (0, 1.4), "ε₁"),
            Part("r", "resistor", "c1", "n1", r, (0, 1.4), (0, 1.4), "r"),
            Part("R1", "resistor", "n1", "n2", p.r_1, (1.3, 2), (2.7, 2), "R₁"),
            Part("R2", "resistor", "n2", "g", p.r_2, (4, 1.4), (4, 0.6), "R₂"),
        ]
        wires = [[(0, 0), (0, 0.6)], [(0, 1.4), (0, 2), (1.3, 2)], [(2.7, 2), (4, 2), (4, 1.4)], [(4, 0.6), (4, 0), (0, 0)]]
        loops = [["E1", "r", "R1", "R2"]]
    elif p.topology == "parallel":
        parts = [
            Part("E1", "cell", "g", "c1", p.emf_1, (0, 0.6), (0, 1.4), "ε₁"),
            Part("r", "resistor", "c1", "n1", r, (0, 1.4), (0, 1.4), "r"),
            Part("R1", "resistor", "n1", "g", p.r_1, (3, 1.4), (3, 0.6), "R₁"),
            Part("R2", "resistor", "n1", "g", p.r_2, (5, 1.4), (5, 0.6), "R₂"),
        ]
        wires = [[(0, 0), (0, 0.6)], [(0, 1.4), (0, 2), (5, 2), (5, 1.4)], [(3, 2), (3, 1.4)], [(3, 0.6), (3, 0)], [(5, 0.6), (5, 0), (0, 0)]]
        loops = [["E1", "r", "R1"], ["R1", "R2"]]
    elif p.topology == "series_parallel":
        parts = [
            Part("E1", "cell", "g", "c1", p.emf_1, (0, 0.6), (0, 1.4), "ε₁"),
            Part("r", "resistor", "c1", "n1", r, (0, 1.4), (0, 1.4), "r"),
            Part("R1", "resistor", "n1", "n2", p.r_1, (0.8, 2), (2.2, 2), "R₁"),
            Part("R2", "resistor", "n2", "g", p.r_2, (3, 1.4), (3, 0.6), "R₂"),
            Part("R3", "resistor", "n2", "g", p.r_3, (5, 1.4), (5, 0.6), "R₃"),
        ]
        wires = [[(0, 0), (0, 0.6)], [(0, 1.4), (0, 2), (0.8, 2)], [(2.2, 2), (5, 2), (5, 1.4)], [(3, 2), (3, 1.4)], [(3, 0.6), (3, 0)], [(5, 0.6), (5, 0), (0, 0)]]
        loops = [["E1", "r", "R1", "R2"], ["R2", "R3"]]
    else:  # two_loop: a cell on each side, R3 shared in the middle
        parts = [
            Part("E1", "cell", "g", "c1", p.emf_1, (0, 0.6), (0, 1.4), "ε₁"),
            Part("r", "resistor", "c1", "n1", r, (0, 1.4), (0, 1.4), "r₁"),
            Part("R1", "resistor", "n1", "n2", p.r_1, (0.8, 2), (2.2, 2), "R₁"),
            Part("R3", "resistor", "n2", "g", p.r_3, (3, 1.4), (3, 0.6), "R₃"),
            Part("R2", "resistor", "n2", "n3", p.r_2, (3.8, 2), (5.2, 2), "R₂"),
            Part("r2", "resistor", "n3", "c2", r, (6, 1.4), (6, 1.4), "r₂"),
            Part("E2", "cell", "g", "c2", p.emf_2, (6, 0.6), (6, 1.4), "ε₂"),
        ]
        wires = [[(0, 0), (0, 0.6)], [(0, 1.4), (0, 2), (0.8, 2)], [(2.2, 2), (3.8, 2)], [(3, 2), (3, 1.4)], [(3, 0.6), (3, 0)], [(5.2, 2), (6, 2), (6, 1.4)], [(6, 0.6), (6, 0), (0, 0)]]
        loops = [["E1", "r", "R1", "R3"], ["R3", "E2", "r2", "R2"]]  # each a continuous path around its loop
    return parts, wires, loops


def mna(parts: list[Part]) -> tuple[dict[str, float], dict[str, float]]:
    """Node voltages (ground 'g' = 0) and the current through every part, from a → b (for a cell, − → +)."""
    nodes = sorted({n for x in parts for n in (x.a, x.b)} - {"g"})
    idx = {n: i for i, n in enumerate(nodes)}
    cells = [x for x in parts if x.type == "cell"]
    n, m = len(nodes), len(cells)
    A = np.zeros((n + m, n + m))
    z = np.zeros(n + m)
    for x in parts:
        if x.type != "resistor" or x.value == 0:
            continue
        gval = 1.0 / x.value
        for u, w in ((x.a, x.b), (x.b, x.a)):
            if u != "g":
                A[idx[u], idx[u]] += gval
                if w != "g":
                    A[idx[u], idx[w]] -= gval
    for k, c in enumerate(cells):  # V(b) − V(a) = emf; the cell's current enters node b
        row = n + k
        if c.b != "g":
            A[row, idx[c.b]] += 1
            A[idx[c.b], row] -= 1
        if c.a != "g":
            A[row, idx[c.a]] -= 1
            A[idx[c.a], row] += 1
        z[row] = c.value
    # a zero internal resistance is a plain wire: merge its nodes by a 0 V source would be cleaner;
    # here it is treated as a tiny resistance (1 µΩ), far below anything else in the circuit
    x = np.linalg.solve(A, z)
    v = {"g": 0.0, **{nd: float(x[idx[nd]]) for nd in nodes}}
    i = {}
    for x_ in parts:
        if x_.type == "resistor":
            i[x_.id] = (v[x_.a] - v[x_.b]) / x_.value
    for k, c in enumerate(cells):
        i[c.id] = float(x[n + k])
    return v, i


def solve(p: CircuitParams) -> Figure:
    parts, wires, loops = _netlist(p)
    for x in parts:  # a zero internal resistance: a tiny one keeps the matrix regular (documented above)
        if x.type == "resistor" and x.value == 0:
            x.value = 1e-6
    v, i = mna(parts)
    by_id = {x.id: x for x in parts}

    # --- checks
    checks: list[FigureCheck] = []
    scale_i = max(abs(c) for c in i.values()) or 1.0
    for node in sorted({nd for x in parts for nd in (x.a, x.b)}):
        net = sum(i[x.id] for x in parts if x.b == node) - sum(i[x.id] for x in parts if x.a == node)
        checks.append(FigureCheck(name=f"Kirchhoff's current law at junction {node}", ok=abs(net) <= 1e-9 * scale_i, value=abs(net) / scale_i, tolerance=1e-9))
    scale_v = max([abs(x.value) for x in parts if x.type == "cell"] + [1.0])
    for k, loop in enumerate(loops):
        total = 0.0
        # walk the loop: a part's "drop" is V(a) − V(b) in the direction a → b, chosen consistently by node chaining
        start = by_id[loop[0]].a
        node, broken = start, False
        for pid in loop:
            x = by_id[pid]
            if node not in (x.a, x.b):
                broken = True  # the listed parts don't form a path: a fault in the netlist, reported, never hidden
                break
            nxt = x.b if x.a == node else x.a
            total += v[nxt] - v[node]
            node = nxt
        closed = not broken and node == start
        checks.append(FigureCheck(name=f"Kirchhoff's voltage law around loop {k + 1}", ok=closed and abs(total) <= 1e-9 * scale_v, value=abs(total) / scale_v if closed else 1.0, tolerance=1e-9, detail="" if closed else "the loop's parts don't join up"))
    supplied = sum(by_id[c].value * i[c] for c in i if by_id[c].type == "cell")
    dissipated = sum(i[x.id] ** 2 * x.value for x in parts if x.type == "resistor")
    checks.append(FigureCheck(name="power supplied = power dissipated", ok=abs(supplied - dissipated) <= 1e-9 * max(abs(supplied), 1e-12), value=abs(supplied - dissipated) / max(abs(supplied), 1e-12), tolerance=1e-9))

    rint = max(p.internal_resistance, 1e-6)
    if p.topology == "series":
        expect = p.emf_1 / (rint + p.r_1 + p.r_2)
        checks.append(_compare("matches I = ε/(r + R₁ + R₂)", i["R1"], expect))
    elif p.topology == "parallel":
        expect = p.emf_1 / (rint + 1 / (1 / p.r_1 + 1 / p.r_2))
        checks.append(_compare("matches I = ε/(r + R₁R₂/(R₁+R₂))", i["E1"], expect))
    elif p.topology == "series_parallel":
        expect = p.emf_1 / (rint + p.r_1 + 1 / (1 / p.r_2 + 1 / p.r_3))
        checks.append(_compare("matches I = ε/(r + R₁ + R₂∥R₃)", i["R1"], expect))
    else:
        # mesh analysis, independently: loop currents J1 (left), J2 (right), both clockwise
        ra, rb = rint + p.r_1 + p.r_3, rint + p.r_2 + p.r_3
        M = np.array([[ra, -p.r_3], [-p.r_3, rb]])
        J = np.linalg.solve(M, np.array([p.emf_1, -p.emf_2]))
        checks.append(_compare("R₃ current matches mesh analysis", i["R3"], float(J[0] - J[1])))

    # --- drawing
    layers = []
    for w in wires:
        layers.append(Line(points=[(float(a), float(b)) for a, b in w], role="wire", width=2))
    readouts = []
    imax = max(abs(i[x.id]) for x in parts if x.type == "resistor") or 1.0
    for x in parts:
        if x.id in ("r", "r2"):
            if p.internal_resistance > 0:
                readouts.append(Readout(id=f"R_{x.id}", label=f"internal resistance {x.label}", value=p.internal_resistance, unit="Ω", source="input"))
            continue
        if x.type == "cell":
            layers.append(Component(id=x.id, type="cell", a=x.pa, b=x.pb, label=x.label, value=f"{x.value:g} V"))
            readouts.append(Readout(id=f"emf_{x.id}", label=f"emf {x.label}", value=x.value, unit="V", source="input"))
            readouts.append(Readout(id=f"I_{x.id}", label=f"current through {x.label}", value=i[x.id], unit="A", source="result", note="negative: the cell is being charged" if i[x.id] < -1e-12 else ""))
        else:
            cur, drop = i[x.id], v[x.a] - v[x.b]
            layers.append(Component(id=x.id, type="resistor", a=x.pa, b=x.pb, label=x.label, value=f"{x.value:g} Ω"))
            mid = ((x.pa[0] + x.pb[0]) / 2, (x.pa[1] + x.pb[1]) / 2)
            horiz = abs(x.pa[1] - x.pb[1]) < 1e-9
            at = (mid[0], mid[1] - 0.35) if horiz else (mid[0] + 0.55, mid[1])
            layers.append(Text(at=at, text=f"{abs(cur):.3g} A", role="current", anchor="middle" if horiz else "start"))
            a, b = (x.pa, x.pb) if cur >= 0 else (x.pb, x.pa)
            way = ("left to right" if b[0] > a[0] else "right to left") if horiz else ("downwards" if b[1] < a[1] else "upwards")
            readouts.append(Readout(id=f"I_{x.id}", label=f"current through {x.label}", value=abs(cur), unit="A", source="result", note=f"flows {way}" if abs(cur) > 1e-12 * imax else ""))
            readouts.append(Readout(id=f"V_{x.id}", label=f"voltage across {x.label}", value=abs(drop), unit="V", source="result"))
    for node, pt in _node_labels(p.topology).items():
        layers.append(Circle(center=pt, r=3.5, px=True, role="wire"))
        layers.append(Text(at=(pt[0] - 0.15, pt[1] + 0.25), text=f"{v[node]:.3g} V", role="label", anchor="end"))
    readouts.append(Readout(id="power", label="power delivered to the resistors", value=dissipated, unit="W", source="result"))

    # current as moving charges: dot speed ∝ |I| (a visual encoding, labelled as such)
    anim = _charge_flow(parts, wires, i, imax, v)
    return Figure(
        engine="circuits",
        title={"series": "Series circuit", "parallel": "Parallel circuit", "series_parallel": "Series–parallel circuit", "two_loop": "Two-cell circuit (Kirchhoff)"}[p.topology],
        caption="Solved with Kirchhoff's laws (nodal analysis); every junction and loop is checked.",
        axes=Axes(bounds=((-1.2, -0.7), (7.0 if p.topology == "two_loop" else 6.0, 2.7)), equal=True, grid=False, show_axes=False, x_unit="", y_unit=""),
        layers=layers,
        animation=anim,
        readouts=readouts,
        checks=checks,
        notes=["Ideal wires; each cell is an emf with an internal resistance.", "Moving dots show conventional current: their speed is proportional to the current (a visual encoding)."],
    )


def _compare(name: str, got: float, want: float) -> FigureCheck:
    err = abs(got - want) / max(abs(want), 1e-12)
    return FigureCheck(name=name, ok=err <= 1e-9, value=err, tolerance=1e-9, detail="an independent method")


def _node_labels(topology: str) -> dict[str, tuple[float, float]]:
    return {
        "series": {"n1": (0, 2), "n2": (4, 2), "g": (0, 0)},
        "parallel": {"n1": (0, 2), "g": (0, 0)},
        "series_parallel": {"n1": (0, 2), "n2": (3, 2), "g": (0, 0)},
        "two_loop": {"n1": (0, 2), "n2": (3, 2), "n3": (6, 2), "g": (0, 0)},
    }[topology]


def _charge_flow(parts, wires, i, imax, v) -> Animation:
    """Dots moving through each resistor in the direction of conventional current."""
    frames: list[dict] = []
    n_frames, n_dots = 150, 3  # dense: the renderer steps these dots frame to frame (they wrap around)
    ts = [k / n_frames for k in range(n_frames)]
    flows = []
    for x in parts:
        if x.type != "resistor" or x.pa == x.pb or abs(i[x.id]) < 1e-12 * imax:
            continue
        a, b = (x.pa, x.pb) if i[x.id] > 0 else (x.pb, x.pa)
        flows.append((x.id, a, b, abs(i[x.id]) / imax))
    for t in ts:
        frame = {}
        for fid, a, b, speed in flows:
            pts = []
            for d in range(n_dots):
                s = (d / n_dots + t * speed) % 1.0
                pts.append((a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s))
            frame[f"flow_{fid}"] = pts
        frames.append(frame)
    return Animation(t=[t * 2.0 for t in ts], frames=frames, loop=True, time_unit="")


ENGINE = Engine(
    name="circuits",
    title="DC circuits",
    description="Resistor networks with cells, solved with Kirchhoff's laws; currents and voltages everywhere.",
    sections=("circuits.circuit_analysis.kirchhoff", "circuits.resistance.resistor_networks", "circuits.current.voltage", "circuits.resistance.ohms_law", "circuits.circuit_analysis.electrical_power"),
    params=CircuitParams,
    solve=solve,
    sliders=(
        Slider("emf_1", "emf ε₁", "V", 0, 24, 0.5),
        Slider("emf_2", "emf ε₂ (two-cell circuit)", "V", 0, 24, 0.5),
        Slider("internal_resistance", "internal resistance r", "Ω", 0, 5, 0.1),
        Slider("r_1", "R₁", "Ω", 0.5, 50, 0.5),
        Slider("r_2", "R₂", "Ω", 0.5, 50, 0.5),
        Slider("r_3", "R₃", "Ω", 0.5, 50, 0.5),
    ),
    choices={"topology": (("series", "Series"), ("parallel", "Parallel"), ("series_parallel", "Series–parallel"), ("two_loop", "Two cells"))},
)
