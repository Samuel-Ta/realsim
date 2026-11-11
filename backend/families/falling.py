"""Falling objects: why a heavier object doesn't necessarily fall faster.

Two balls of the same size but different mass fall side by side twice: in a vacuum tube, and
through still air. Each ball obeys

    m·a = −m·g − ½·ρ·C_d·A·v·|v|        (y up; the drag term only in air)

so a = −g − (k/m)·v·|v| with k = ½·ρ·C_d·A. In vacuum a = −g for every mass; in air the same
drag slows a lighter ball more. Assumptions, stated to the student: still air of uniform density,
quadratic drag (C_d ≈ 0.47 for a sphere at these speeds), no buoyancy, no spin, a rigid
ground that stops each ball dead.

Validation against closed forms: vacuum fall time √(2h/g); with drag, terminal speed
v_t = √(2mg/(ρ·C_d·A)) and v(t) = v_t·tanh(g·t/v_t) while falling from rest.
"""

import math
import re
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field, model_validator

from mechanics.math.vectors import vec
from mechanics.numerical.integrators import Event
from simulation.scene import (
    Annotation,
    EducationalLayer,
    ForceRecord,
    GraphDefinition,
    PhysicalLayer,
    PhysicalObject,
    Quantity,
    Regime as RegimeModel,
    SceneGraph,
    Series,
    Step,
    VisualLayer,
    VisualObject,
)
from simulation.scene_export import check_models, force_display, timeline_model, v3
from simulation.state import BodyState, SimulationState
from simulation.timeline import Regime, Timeline, run
from simulation.validation import Check, energy_drift, no_penetration
from teaching.lessons import LessonBuilder

from .base import Family, Field as InputField, LengthQ, MassQ, fmt, fmt_in, make_compare

T_MAX = 120.0
BODIES = ("heavy_vacuum", "light_vacuum", "heavy_air", "light_air")
NAMES = {
    "heavy_vacuum": "the heavy ball in the vacuum tube",
    "light_vacuum": "the light ball in the vacuum tube",
    "heavy_air": "the heavy ball in air",
    "light_air": "the light ball in air",
}
ASSUMPTIONS = [
    "Still air at uniform density; the vacuum tube has no air at all.",
    "Quadratic air drag, D = ½·ρ·C_d·A·v², with C_d = 0.47 for a smooth sphere at these speeds.",
    "No buoyancy and no spin; both balls of a pair are the same size.",
    "The ground stops each ball where it lands (no bounce).",
]


def group_name(bodies: list[str]) -> str:
    if len(bodies) == len(BODIES):
        return "all four balls"
    if sorted(bodies) == sorted(["heavy_vacuum", "light_vacuum"]):
        return "both balls in the vacuum tube"
    if sorted(bodies) == sorted(["heavy_air", "light_air"]):
        return "both balls in air"
    return " and ".join(NAMES[b] for b in bodies)


class FallingParams(BaseModel):
    mass_heavy_kg: float = Field(7.0, gt=0, le=1000)
    mass_light_kg: float = Field(0.1, gt=0, le=1000)
    radius_m: float = Field(0.11, gt=0.005, le=2)
    height_m: float = Field(10.0, gt=0.1, le=500)
    drag_coefficient: float = Field(0.47, gt=0, le=3)
    air_density: float = Field(1.225, ge=0, le=5)
    g: float = Field(9.81, gt=0, le=30)

    @model_validator(mode="after")
    def _order(self) -> "FallingParams":
        if self.mass_light_kg > self.mass_heavy_kg:
            raise ValueError("the heavy ball's mass must be at least the light ball's")
        return self

    @property
    def area(self) -> float:
        return math.pi * self.radius_m**2

    @property
    def k(self) -> float:
        """½·ρ·C_d·A: drag force per (speed squared), N/(m/s)²."""
        return 0.5 * self.air_density * self.drag_coefficient * self.area

    def mass(self, body: str) -> float:
        return self.mass_heavy_kg if body.startswith("heavy") else self.mass_light_kg

    def in_air(self, body: str) -> bool:
        return body.endswith("_air")

    def terminal(self, body: str) -> float:
        return math.sqrt(self.mass(body) * self.g / self.k) if self.k > 0 else math.inf


class FallingSpec(BaseModel):
    """What the problem reader fills in: only what the problem states."""

    heavy_object: str | None = None  # e.g. "bowling ball"
    light_object: str | None = None
    mass_heavy: MassQ | None = None
    mass_light: MassQ | None = None
    radius: LengthQ | None = None
    diameter: LengthQ | None = None
    height: LengthQ | None = None
    no_air: bool = False  # true only if the problem says vacuum, the Moon, or no air resistance


# --- The physics ------------------------------------------------------------------------


class Model:
    def __init__(self, p: FallingParams) -> None:
        self.p = p
        self.r = p.radius_m
        span = max(8 * p.radius_m, 0.1 * p.height_m, 0.5)  # room between the balls, for seeing them
        self.x = {"heavy_vacuum": -span * 0.45, "light_vacuum": span * 0.45, "heavy_air": span * 2.0, "light_air": span * 2.9}
        self.y0 = p.height_m + self.r  # centre height at release: the ball's bottom is h above the ground
        self.k = {b: (p.k if p.in_air(b) else 0.0) for b in BODIES}
        self.m = {b: p.mass(b) for b in BODIES}

    # state: for each body i: y, v, drag work, energy absorbed on landing  (4 × 4 = 16)
    def _i(self, b: str) -> int:
        return BODIES.index(b) * 4

    def accel(self, b: str, v: float) -> float:
        return -self.p.g - self.k[b] / self.m[b] * v * abs(v)

    def drag(self, b: str, v: float) -> float:
        return -self.k[b] * v * abs(v)  # along +y (up) while falling

    def regime(self, landed: frozenset) -> Regime:
        def rhs(t, y):
            out = np.zeros_like(y)
            for b in BODIES:
                i = self._i(b)
                if b in landed:
                    continue
                v = y[i + 1]
                out[i] = v
                out[i + 1] = self.accel(b, v)
                out[i + 2] = self.k[b] * abs(v) ** 3  # rate of work done against drag
            return out

        def observe(t, y):
            bodies, forces = {}, {}
            ke = pe = wd = absorbed = 0.0
            for b in BODIES:
                i = self._i(b)
                yy, v = y[i], (0.0 if b in landed else y[i + 1])
                a = 0.0 if b in landed else self.accel(b, v)
                bodies[b] = BodyState(vec(self.x[b], yy), vec(0, v), vec(0, a))
                if self.p.in_air(b):
                    forces[f"D_{b}"] = vec(0, self.drag(b, v))
                ke += 0.5 * self.m[b] * v * v
                pe += self.m[b] * self.p.g * (yy - self.r)
                wd += y[i + 2]
                absorbed += y[i + 3]
            energy = {"kinetic": ke, "potential": pe, "dissipated": wd, "absorbed": absorbed, "total": ke + pe + wd + absorbed}
            return SimulationState(t, bodies, energy, name, forces)

        events = [Event(f"lands:{b}", (lambda t, y, i=self._i(b): y[i] - self.r), -1) for b in BODIES if b not in landed]
        name = "all falling" if not landed else ("all landed" if len(landed) == len(BODIES) else "some landed")
        return Regime(name, rhs, observe, events)

    def transition(self, regime: Regime, event: str, t: float, y: np.ndarray):
        """A ball reaches the ground: it stops there and the ground absorbs its kinetic energy.

        Every ball at the ground at this instant lands together (the two vacuum balls follow the same
        equation, so they arrive at the same time).
        """
        y = y.copy()
        tol = 1e-9 * max(1.0, self.p.height_m)
        now = [b for b in BODIES if b not in self.landed and y[self._i(b)] - self.r <= tol]
        for b in now:
            i = self._i(b)
            v = y[i + 1]
            self.landings[b] = (t, abs(v))
            y[i + 3] += 0.5 * self.m[b] * v * v
            y[i], y[i + 1] = self.r, 0.0
        self.landed = self.landed | frozenset(now)
        speeds = sorted({fmt(self.landings[b][1]) for b in now})
        who = group_name(now)
        description = f"{who} {'land' if len(now) > 1 else 'lands'} after {fmt(t)} s, at {' and '.join(speeds)} m/s"
        if len(self.landed) == len(BODIES):
            return None, y, "lands", description
        return self.regime(self.landed), y, "lands", description

    def simulate(self) -> Timeline:
        self.landed: frozenset = frozenset()
        self.landings: dict[str, tuple[float, float]] = {}  # body -> (time, speed just before landing)
        y0 = np.zeros(4 * len(BODIES))
        for b in BODIES:
            y0[self._i(b)] = self.y0
        return run(self.regime(frozenset()), y0, T_MAX, self.transition, sample_dt=1 / 60, max_events=8)


# --- The scene ------------------------------------------------------------------------------


def solve(p: FallingParams) -> SceneGraph:
    m = Model(p)
    tl = m.simulate()
    g, h = p.g, p.height_m
    land = m.landings

    W = {b: m.m[b] * g for b in BODIES}
    t_vac = math.sqrt(2 * h / g)
    vt = {b: p.terminal(b) for b in ("heavy_air", "light_air")}
    v_ref = 5.0 if all(v > 6.0 for v in vt.values()) else 0.5 * min(vt.values())
    d_ref = p.k * v_ref**2
    a_ref = {b: g - d_ref / m.m[b] for b in ("heavy_air", "light_air")}

    def q(id, symbol, name, value, unit, key=False, note=""):
        return Quantity(id=id, symbol=symbol, name=name, value=value, unit=unit, source="result", key=key, note=note)

    results = [
        q("t_vacuum", "t", "time to fall in the vacuum tube (both balls)", land["heavy_vacuum"][0], "s", key=True),
        q("t_heavy_air", "t", "time to fall in air, heavy ball", land["heavy_air"][0], "s", key=True),
        q("t_light_air", "t", "time to fall in air, light ball", land["light_air"][0], "s", key=True),
        q("gap", "Δt", "how much later the light ball lands in air", land["light_air"][0] - land["heavy_air"][0], "s", key=True),
        q("v_vacuum", "v", "landing speed in the vacuum tube", land["heavy_vacuum"][1], "m/s"),
        q("v_heavy_air", "v", "landing speed in air, heavy ball", land["heavy_air"][1], "m/s"),
        q("v_light_air", "v", "landing speed in air, light ball", land["light_air"][1], "m/s"),
        q("vt_heavy", "v_t", "terminal speed, heavy ball", finite(vt["heavy_air"]), "m/s", note="" if p.k > 0 else "no air, so no terminal speed"),
        q("vt_light", "v_t", "terminal speed, light ball", finite(vt["light_air"]), "m/s", key=p.k > 0, note="" if p.k > 0 else "no air, so no terminal speed"),
        q("W_heavy", "W", "weight of the heavy ball", W["heavy_air"], "N"),
        q("W_light", "W", "weight of the light ball", W["light_air"], "N"),
        q("v_ref", "v", "a reference speed for comparing drag", v_ref, "m/s"),
        q("D_ref", "D", "drag on either ball at that speed", d_ref, "N"),
        q("a_heavy_ref", "a", "heavy ball's acceleration at that speed", a_ref["heavy_air"], "m/s²"),
        q("a_light_ref", "a", "light ball's acceleration at that speed", a_ref["light_air"], "m/s²"),
        q("t_vacuum_formula", "t", "vacuum fall time from √(2h/g)", t_vac, "s"),
    ]
    inputs = [
        Quantity(id="mass_heavy_kg", symbol="m₁", name="heavy ball's mass", value=p.mass_heavy_kg, unit="kg", source="input"),
        Quantity(id="mass_light_kg", symbol="m₂", name="light ball's mass", value=p.mass_light_kg, unit="kg", source="input"),
        Quantity(id="radius_m", symbol="r", name="radius of each ball", value=p.radius_m, unit="m", source="input"),
        Quantity(id="height_m", symbol="h", name="drop height", value=p.height_m, unit="m", source="input"),
        Quantity(id="drag_coefficient", symbol="C_d", name="drag coefficient", value=p.drag_coefficient, unit="", source="input"),
        Quantity(id="air_density", symbol="ρ", name="air density", value=p.air_density, unit="kg/m³", source="input"),
        Quantity(id="g", symbol="g", name="gravity", value=g, unit="m/s²", source="input"),
    ]

    # forces: weight on every ball; drag on the two in air, varying with speed (largest value in the record)
    forces = []
    for b in BODIES:
        forces.append(ForceRecord(id=f"W_{b}", kind="gravity", body=b, offset=(0, 0, 0), vector=v3(vec(0, -W[b])), magnitude=W[b], symbol="W", label="weight"))
    for b in ("heavy_air", "light_air"):
        d_max = p.k * land[b][1] ** 2
        forces.append(
            ForceRecord(
                id=f"D_{b}", kind="applied", body=b, offset=(0, 0, 0), vector=v3(vec(0, max(d_max, 1e-9))), magnitude=d_max,
                symbol="D", label="air drag", varies=True,
            )
        )

    steps = worked_steps(p, m, land, vt, v_ref, d_ref, a_ref, t_vac)
    lesson = build_lesson(p, steps, tl)
    answer = "together" if abs(land["light_air"][0] - land["heavy_air"][0]) < 1e-3 else ("heavy" if land["heavy_air"][0] < land["light_air"][0] else "light")
    predictions = [
        {
            "id": "which_first", "question": "Before we drop them: in air, which ball lands first?",
            "choices": [{"id": "heavy", "label": "The heavy one"}, {"id": "light", "label": "The light one"}, {"id": "together", "label": "They land together"}],
            "answer": answer,
            "explanation": "Drag depends on size and speed, not mass, so the same drag slows the lighter ball more.",
        },
        {
            "id": "moon_check", "kind": "check",
            "question": "On the Moon there is no air. An astronaut drops a hammer and a feather together. Which lands first?",
            "choices": [{"id": "hammer", "label": "The hammer"}, {"id": "feather", "label": "The feather"}, {"id": "together", "label": "They land together"}],
            "answer": "together",
            "explanation": "With no air there is no drag, so a = mg/m = g for both, exactly like the vacuum tube. (Apollo 15 did this in 1971.)",
        },
    ]

    # checks: the solver against closed forms, and the invariants
    checks: list[Check] = [
        energy_drift(tl, 1e-7),
        no_penetration(tl, "never below the ground", lambda s: min(s.bodies[b].position[1] - m.r for b in BODIES), tol=1e-7, samples=300),
        Check("vacuum time = √(2h/g)", abs(land["heavy_vacuum"][0] - t_vac) <= 1e-7 * t_vac, abs(land["heavy_vacuum"][0] - t_vac), 1e-7 * t_vac),
    ]
    if p.k > 0:
        worst = 0.0
        for st in tl.segments[0].states:  # stored solver states, while every ball is still falling
            v_exact = vt["light_air"] * math.tanh(g * st.time / vt["light_air"])
            worst = max(worst, abs(abs(st.bodies["light_air"].velocity[1]) - v_exact))
        checks.append(Check("air fall matches v_t·tanh(g·t/v_t)", worst <= 1e-6 * vt["light_air"], worst, 1e-6 * vt["light_air"], "largest speed difference, m/s"))

    # geometry: a ground, a vacuum tube around the left pair, the four balls
    span = m.x["light_air"] - m.x["heavy_vacuum"]
    top = m.y0 + m.r
    tube_r = abs(m.x["heavy_vacuum"]) + m.r * 2.6
    objects = [
        PhysicalObject(id="ground", type="ground", position=(m.x["heavy_air"] * 0.5, 0, 0), dimensions={"width": span * 4, "depth": span * 2}),
        PhysicalObject(id="tube", type="tube", position=(0, 0, 0), dimensions={"radius": tube_r, "height": top + m.r * 2}, label="vacuum tube"),
    ]
    for b in BODIES:
        objects.append(
            PhysicalObject(id=b, type="ball", position=(m.x[b], m.y0, 0), dimensions={"radius": m.r}, mass=m.m[b], dynamic=True, label=NAMES[b])
        )
    size = max(top, span * 2)
    detail = max(12 * m.r, 1.0)  # what the eye works at: a few ball sizes, not the 10 m drop
    displays, npm = force_display(forces, detail)
    visual = VisualLayer(
        objects=[VisualObject(id="ground", geometry="plane", material="graphite"), VisualObject(id="tube", geometry="tube", material="frosted_glass")]
        + [VisualObject(id=b, geometry="sphere", material="steel" if b.startswith("heavy") else "rubber_orange") for b in BODIES],
        forces=displays,
        newtons_per_metre=npm,
        bounds=((m.x["heavy_vacuum"] - tube_r * 2, 0.0, -tube_r * 2), (m.x["light_air"] + tube_r * 2, top * 1.05, tube_r * 2)),
        detail_scale=detail,
    )

    x_dim = m.x["heavy_vacuum"] - tube_r * 1.6
    annotations = [
        Annotation(
            id="height", kind="dimension", quantity_id="height_m", text="h =", caption="DROP HEIGHT",
            points=[(x_dim, 0, 0), (x_dim, p.height_m, 0)],
            anchor=(x_dim, p.height_m * 0.5, 0),
        ),
        Annotation(id="vacuum_label", kind="label", text="VACUUM", caption="NO AIR", anchor=(0, top + m.r * 3, 0)),
        Annotation(id="air_label", kind="label", text="AIR", caption="ρ = " + fmt_in(p.air_density) + " kg/m³", anchor=((m.x["heavy_air"] + m.x["light_air"]) / 2, top + m.r * 3, 0)),
    ]
    for b in BODIES:
        annotations.append(
            Annotation(
                id=f"mass_{b}", kind="label", quantity_id="mass_heavy_kg" if b.startswith("heavy") else "mass_light_kg",
                caption="HEAVY BALL" if b.startswith("heavy") else "LIGHT BALL", follows=b, anchor=(0, m.r * 2.6, 0),
            )
        )

    graphs = [speed_graph(tl, vt, land)]
    return SceneGraph(
        family="falling",
        title=f"A {fmt_in(p.mass_heavy_kg)} kg ball and a {fmt_in(p.mass_light_kg)} kg ball, the same size, dropped {fmt_in(h)} m",
        frames=[],
        physical=PhysicalLayer(objects=objects, forces=forces, constraints=[]),
        visual=visual,
        educational=EducationalLayer(
            inputs=inputs, results=results, steps=steps,
            regime=RegimeModel(
                name="heavy lands first in air" if answer == "heavy" else ("together" if answer == "together" else "light lands first"),
                reason=(
                    f"in air the light ball lands {fmt(land['light_air'][0] - land['heavy_air'][0])} s later; in the vacuum tube both land together "
                    f"after {fmt(land['heavy_vacuum'][0])} s. Mass changes nothing in a vacuum; in air, what matters is drag compared with weight"
                ),
            ),
            lesson=lesson, predictions=predictions, annotations=annotations, graphs=graphs, assumptions=ASSUMPTIONS,
        ),
        timeline=timeline_model(tl),
        checks=check_models(checks),
    )


def finite(v: float) -> float | None:
    return v if math.isfinite(v) else None


def speed_graph(tl: Timeline, vt: dict, land: dict) -> GraphDefinition:
    """Each ball's speed until it lands (its last point is the speed just before landing)."""
    t_end = tl.t_end
    ts = [t_end * i / 200 for i in range(201)]
    series = []
    for b, label, style, color in (
        ("heavy_vacuum", "heavy, vacuum", "dashed", "heavy"),
        ("light_vacuum", "light, vacuum", "dashed", "light"),
        ("heavy_air", "heavy, air", "solid", "heavy"),
        ("light_air", "light, air", "solid", "light"),
    ):
        t_land, v_land = land[b]
        tb = [t for t in ts if t < t_land]
        yb = [abs(float(tl.state_at(t).bodies[b].velocity[1])) for t in tb]
        series.append(Series(id=b, label=label, body=b, style=style, color=color, t=tb + [t_land], y=yb + [v_land]))
    top = max(s for se in series for s in se.y)
    guides = [
        {"y": vt[b], "label": f"terminal speed, {b.split('_')[0]} ball", "quantity_id": f"vt_{b.split('_')[0]}"}
        for b in ("light_air", "heavy_air")
        if math.isfinite(vt[b]) and vt[b] < 1.5 * top
    ]
    return GraphDefinition(id="speed", title="Speed while falling", x_label="time", x_unit="s", y_label="speed", y_unit="m/s", series=series, guides=guides)


def worked_steps(p, m, land, vt, v_ref, d_ref, a_ref, t_vac) -> list[Step]:
    g, h = p.g, p.height_m
    unit = lambda u: r"\,\mathrm{" + u + "}"  # noqa: E731
    steps = [
        Step(
            id="vacuum", title="In a vacuum, mass cancels",
            text="Gravity pulls harder on the heavy ball, but it also has more mass to speed up. The two cancel exactly: every ball falls with acceleration g.",
            equation="a = F/m = m·g/m = g", substituted=f"t = √(2h/g) = √(2 × {fmt_in(h)} / {fmt_in(g)}) = {fmt(t_vac)} s for both",
            equation_tex=r"a = \frac{F}{m} = \frac{m g}{m} = g",
            substituted_tex=rf"t = \sqrt{{\tfrac{{2h}}{{g}}}} = \sqrt{{\tfrac{{2 \times {fmt_in(h)}}}{{{fmt_in(g)}}}}} = {fmt(t_vac)}{unit('s')}",
            result_ids=["t_vacuum"], show=["heavy_vacuum", "light_vacuum"], key=True,
        ),
        Step(
            id="drag", title="In air, drag pushes up",
            text="Air resistance depends on the ball's size, shape and speed, not on its mass. Two balls the same size feel the same drag at the same speed.",
            equation="D = ½·ρ·C_d·A·v²",
            substituted=f"at {fmt(v_ref)} m/s: D = ½ × {fmt_in(p.air_density)} × {fmt_in(p.drag_coefficient)} × {fmt(p.area)} × {fmt(v_ref)}² = {fmt(d_ref)} N for either ball",
            equation_tex=r"D = \tfrac{1}{2}\,\rho\, C_d\, A\, v^2",
            substituted_tex=rf"D = \tfrac{{1}}{{2}} \times {fmt_in(p.air_density)} \times {fmt_in(p.drag_coefficient)} \times {fmt(p.area)} \times {fmt(v_ref)}^2 = {fmt(d_ref)}{unit('N')}",
            result_ids=["D_ref"], show=["D_heavy_air", "D_light_air"], key=True,
        ),
        Step(
            id="newton", title="Newton's second law, with drag",
            text="The drag is subtracted from the weight and shared over the mass. The same drag takes much more acceleration away from a light ball.",
            equation="a = g − D/m",
            substituted=f"heavy: {fmt_in(g)} − {fmt(d_ref)}/{fmt_in(p.mass_heavy_kg)} = {fmt(a_ref['heavy_air'])} m/s²;  light: {fmt_in(g)} − {fmt(d_ref)}/{fmt_in(p.mass_light_kg)} = {fmt(a_ref['light_air'])} m/s²",
            equation_tex=r"a = g - \frac{D}{m}",
            substituted_tex=rf"a_{{\text{{heavy}}}} = {fmt(a_ref['heavy_air'])}{unit('m/s^2')}, \quad a_{{\text{{light}}}} = {fmt(a_ref['light_air'])}{unit('m/s^2')}",
            result_ids=["a_heavy_ref", "a_light_ref"], show=["heavy_air", "light_air"], key=True,
        ),
        Step(
            id="terminal", title="Terminal speed",
            text="Each ball speeds up until drag grows to equal its weight. Then it stops speeding up. A lighter ball reaches that balance at a lower speed.",
            equation="v_t = √(2·m·g / (ρ·C_d·A))",
            substituted=f"heavy: {fmt(vt['heavy_air'])} m/s;  light: {fmt(vt['light_air'])} m/s" if p.k > 0 else "no air: drag is zero, so there is no terminal speed",
            equation_tex=r"v_t = \sqrt{\frac{2 m g}{\rho\, C_d\, A}}",
            substituted_tex=rf"v_{{t,\text{{heavy}}}} = {fmt(vt['heavy_air'])}{unit('m/s')}, \quad v_{{t,\text{{light}}}} = {fmt(vt['light_air'])}{unit('m/s')}" if p.k > 0 else r"\rho = 0 \;\Rightarrow\; D = 0",
            result_ids=["vt_heavy", "vt_light"], show=["light_air"],
        ),
        Step(
            id="answer", title="The answer",
            text=(
                f"In the vacuum tube both balls land together after {fmt(land['heavy_vacuum'][0])} s. "
                f"In air the heavy ball lands after {fmt(land['heavy_air'][0])} s and the light one {fmt(land['light_air'][0] - land['heavy_air'][0])} s later. "
                "Weight alone doesn't decide how fast things fall: what matters is air resistance compared with weight."
            ),
            result_ids=["t_vacuum", "t_heavy_air", "t_light_air", "gap"], show=["heavy_air", "light_air"],
        ),
    ]
    return steps


def build_lesson(p, steps: list[Step], tl) -> list[dict]:
    L = LessonBuilder()
    by = {s.id: s for s in steps}
    L.add("show_scene", say="Two pairs of balls, each pair the same size: one heavy, one light. The left pair is in a vacuum tube; the right pair falls through air.", view="overview", duration=1.4)
    L.add("buddy_point", "tube", duration=0.4)
    for b in ("heavy_air", "light_air"):
        L.add("grow_force", f"W_{b}", duration=0.5)
        L.add("grow_force", f"D_{b}", duration=0.4)
    L.add("play_motion", say="Watch them fall.", speed=0.5, duration=0.5)
    for e in tl.events:
        L.add("say", say=f"{e.description[0].upper()}{e.description[1:]}.", clock="event", on_event=e.id, duration=1.5)
    L.add("show_equation", "vacuum", say=by["vacuum"].text, duration=1.5)
    L.add("show_answer", "t_vacuum", duration=0.8)
    L.add("show_equation", "drag", say=by["drag"].text, duration=1.5)
    L.add("buddy_trace", "D_light_air", duration=0.5)
    L.add("show_equation", "newton", say=by["newton"].text, duration=1.5)
    L.add("show_equation", "terminal", say=by["terminal"].text, duration=1.5)
    L.add("show_answer", "gap", say=by["answer"].text, duration=1.5)
    return L.dump()


# --- Reading a problem ---------------------------------------------------------------------------

NO_AIR_WORDS = re.compile(r"\b(vacuum|moon|no air|without air|airless|ignore air|neglect air)\b", re.I)


def check_text(spec: FallingSpec, text: str) -> tuple[FallingSpec, list[str]]:
    if spec.no_air and not NO_AIR_WORDS.search(text):
        return spec.model_copy(update={"no_air": False}), ["no_air"]
    return spec, []


def from_spec(spec: FallingSpec) -> tuple[FallingParams, list[str], list[str]]:
    from units import to_si_length, to_si_mass

    given: dict = {}
    got: list[str] = []
    if spec.mass_heavy:
        given["mass_heavy_kg"] = to_si_mass(spec.mass_heavy)
        got.append("mass_heavy_kg")
    if spec.mass_light:
        given["mass_light_kg"] = to_si_mass(spec.mass_light)
        got.append("mass_light_kg")
    if "mass_heavy_kg" in given and "mass_light_kg" in given and given["mass_light_kg"] > given["mass_heavy_kg"]:
        given["mass_heavy_kg"], given["mass_light_kg"] = given["mass_light_kg"], given["mass_heavy_kg"]
    if spec.radius:
        given["radius_m"] = to_si_length(spec.radius)
        got.append("radius_m")
    elif spec.diameter:
        given["radius_m"] = to_si_length(spec.diameter) / 2
        got.append("radius_m")
    if spec.height:
        given["height_m"] = to_si_length(spec.height)
        got.append("height_m")
    if spec.no_air:
        given["air_density"] = 0.0
        got.append("air_density")
    params = FallingParams(**given)
    assumed = [f for f in ("mass_heavy_kg", "mass_light_kg", "radius_m", "height_m", "drag_coefficient", "air_density", "g") if f not in got]
    return params, got, assumed


FAMILY = Family(
    name="falling",
    title="Falling objects",
    description="Objects dropped from a height, in a vacuum or through air: does a heavier object fall faster? Air resistance, terminal speed.",
    examples=(
        "Why does a heavier object not necessarily fall faster than a lighter object?",
        "A 7 kg bowling ball and a 0.1 kg plastic ball of the same size are dropped from 10 m. Which lands first, and by how much?",
        "If a hammer and a feather are dropped on the Moon, which lands first?",
    ),
    spec=FallingSpec,
    params=FallingParams,
    from_spec=from_spec,
    solve=solve,
    fields=(
        InputField("mass_heavy_kg", "Heavy ball's mass m₁", "kg", 0.1, 20, 0.1, group="The balls"),
        InputField("mass_light_kg", "Light ball's mass m₂", "kg", 0.01, 20, 0.01, group="The balls"),
        InputField("radius_m", "Radius of each ball r", "m", 0.02, 0.5, 0.01, group="The balls"),
        InputField("height_m", "Drop height h", "m", 1, 100, 0.5, group="The drop"),
        InputField("drag_coefficient", "Drag coefficient C_d", "", 0.1, 1.5, 0.01, group="The air"),
        InputField("air_density", "Air density ρ", "kg/m³", 0, 2, 0.005, group="The air"),
    ),
    compare=make_compare(["t_heavy_air", "t_light_air", "gap", "vt_light", "t_vacuum"]),
    reader_check=check_text,
    sections=("mechanics.forces.drag", "mechanics.kinematics.suvat", "gravitation.universal.g_field"),
    reader_concept=("Do heavy things fall faster than light things?", "heavier objects fall faster"),
    reader_guide="""Fields:
- heavy_object, light_object: what is dropped, in a few words (e.g. "bowling ball", "feather"), or null.
- mass_heavy, mass_light: {value, unit} (kg, g, lbm, slug) or null.
- radius or diameter: {value, unit} (m, cm, mm, km, ft, in) or null.
- height: the drop height, {value, unit} or null.
- no_air: true only if the problem says vacuum, the Moon, no air or air resistance neglected.""",
    reader_examples=(
        (
            "A 5 kg shot put and a 50 g ping-pong ball are dropped from a 20 m tower. Which hits the ground first?",
            FallingSpec(heavy_object="shot put", light_object="ping-pong ball", mass_heavy={"value": 5, "unit": "kg"}, mass_light={"value": 50, "unit": "g"}, height={"value": 20, "unit": "m"}),
        ),
        (
            "Do heavy things fall faster than light things?",
            FallingSpec(),
        ),
    ),
)
