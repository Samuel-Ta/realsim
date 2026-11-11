"""The incline: a block or a round body on a slope, with static and kinetic friction.

The reference family: it uses every part of the engine.

Sign convention (in the code and in the worked solution): s and v are measured
down the slope; ω is positive in the sense of rolling down the slope; the slip
speed is v_slip = v − ω·r. Friction f is measured down the slope too (it is
usually negative: up the slope).

Regimes:
- block: holds (static), slides down, slides up (it was pushed up);
- round body: holds (only on a level surface), rolls without slipping,
  slides while rotating (a = g·sinθ + f/m, I·α = −f·r with f = −sign(v_slip)·μk·N),
  or slides without rotating (frictionless);
- events: stops (v = 0, then a fresh stick check), starts rolling (v_slip = 0,
  then rolling only if the friction needed is within μs·N), reaches the bottom
  or the top of the slope.

Rolling without slipping, a = g·sinθ/(1 + k) with k = I/(m·r²) (5/7·g·sinθ for a
uniform solid sphere), assumes a rigid surface and no applied torque; it needs
μs ≥ k/(1 + k)·tanθ (2/7·tanθ for the solid sphere).
"""

import math
import re
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field, model_validator

from mechanics.constraints.contact import single_contact
from mechanics.math import frames
from mechanics.math.rotations import from_axis_angle
from mechanics.math.vectors import EZ, vec
from mechanics.numerical.integrators import Event
from simulation.scene import (
    Component,
    Decomposition,
    ConstraintRecord,
    EducationalLayer,
    ForceRecord,
    PhysicalLayer,
    PhysicalObject,
    Quantity,
    Regime as RegimeModel,
    SceneGraph,
    Step,
    VisualLayer,
    VisualObject,
)
from simulation.scene_export import check_models, force_display, frame_model, timeline_model, v3
from simulation.state import BodyState, SimulationState
from simulation.timeline import Regime, Timeline, run
from simulation.validation import Check, energy_drift, no_penetration, residual
from teaching.lessons import LessonBuilder

from .base import AngleQ, Family, Field as InputField, LengthQ, MassQ, SpeedQ, boundary, fmt, fmt_in

Shape = Literal["solid_sphere", "hollow_sphere", "solid_cylinder", "ring"]
K_SHAPE = {"solid_sphere": 2 / 5, "hollow_sphere": 2 / 3, "solid_cylinder": 1 / 2, "ring": 1.0}  # I / (m r²)
SHAPE_NAME = {"solid_sphere": "solid ball", "hollow_sphere": "hollow ball", "solid_cylinder": "solid cylinder", "ring": "ring"}
T_MAX = 8.0


class InclineParams(BaseModel):
    body: Literal["block", "round"] = "block"
    shape: Shape = "solid_sphere"
    mass_kg: float = Field(5.0, gt=0, le=1000)
    angle_deg: float = Field(30.0, ge=0, le=80)
    mu_s: float = Field(0.4, ge=0, le=2)
    mu_k: float = Field(0.3, ge=0, le=2)
    g: float = Field(9.81, gt=0, le=30)
    slope_length_m: float = Field(3.0, gt=0.1, le=50)
    initial_speed_m_s: float = Field(0.0, ge=-30, le=30)  # down the slope; negative: pushed up it
    size_m: float = Field(0.0, ge=0, le=5)  # block side / ball radius; 0: chosen to suit the slope

    @model_validator(mode="after")
    def _friction(self) -> "InclineParams":
        if self.mu_k > self.mu_s:
            raise ValueError("kinetic friction μk can't be larger than static friction μs")
        return self

    @property
    def size(self) -> float:
        return self.size_m or (0.07 if self.body == "round" else 0.12) * self.slope_length_m

    @property
    def k(self) -> float:
        return K_SHAPE[self.shape] if self.body == "round" else 0.0


class InclineSpec(BaseModel):
    """What the problem reader fills in: only what the problem states."""

    body: Literal["block", "ball", "cylinder", "ring", "hollow_ball", "unspecified"] = "unspecified"
    mass: MassQ | None = None
    angle: AngleQ | None = None
    mu_s: float | None = None
    mu_k: float | None = None
    frictionless: bool = False
    slope_length: LengthQ | None = None
    initial_speed: SpeedQ | None = None
    initial_direction: Literal["down", "up", "unspecified"] = "unspecified"


# --- The physics ------------------------------------------------------------------


class Model:
    """One incline problem: geometry, forces and the regime rules."""

    def __init__(self, p: InclineParams) -> None:
        self.p = p
        th = math.radians(p.angle_deg)
        self.th = th
        self.frame = frames.incline(p.angle_deg, vec(0.0, p.slope_length_m * math.sin(th)))
        self.d, self.n = self.frame.x, self.frame.y  # down the slope, out of the surface
        self.m, self.g = p.mass_kg, p.g
        self.W = self.m * self.g
        self.N = self.W * math.cos(th)
        self.pull = self.W * math.sin(th)  # weight's component down the slope
        self.r = p.size / 2 if p.body == "block" else p.size  # centre height above the surface
        self.I = p.k * self.m * self.r**2 if p.body == "round" else 0.0
        self.start_s = 0.0 if p.initial_speed_m_s >= 0 else 0.65 * p.slope_length_m
        self.length = p.slope_length_m

    # world pose of the body for a slope position s
    def centre(self, s: float) -> np.ndarray:
        return self.frame.origin + s * self.d + self.r * self.n

    def height(self, s: float) -> float:
        return (self.length - s) * math.sin(self.th)  # of the contact point, above the bottom

    # -- regimes --
    def regime(self, name: str) -> Regime:
        p, g, th = self.p, self.g, self.th
        mk = p.mu_k
        rate = {"slides_down": 1, "slides_up": -1}

        def observe_with(acc_fn):
            def observe(t, y):
                s, v, phi, w, e_d = y
                a, alpha = acc_fn(y)
                body = BodyState(
                    self.centre(s),
                    v * self.d,
                    a * self.d,
                    from_axis_angle(EZ, -phi) if p.body == "round" else self.frame.quaternion,
                    vec(0, 0, -w),
                )
                ke = 0.5 * self.m * v * v + 0.5 * self.I * w * w
                pe = self.m * g * self.height(s)
                return SimulationState(t, {"body": body}, {"kinetic": ke, "potential": pe, "dissipated": e_d, "total": ke + pe + e_d}, name)

            return observe

        bottom = Event("bottom", lambda t, y: y[0] - self.length, +1)
        top = Event("top", lambda t, y: y[0], -1)

        if name == "holds":
            return Regime(name, None, observe_with(lambda y: (0.0, 0.0)))
        if name in rate:  # a block (or a frictionless round body) sliding without rotating
            def acc(y):  # friction opposes the motion: up the slope when sliding down, down it when sliding up
                return g * math.sin(th) - rate[name] * mk * g * math.cos(th), 0.0

            def rhs(t, y):
                a, _ = acc(y)
                return np.array([y[1], a, y[3], 0.0, mk * self.N * abs(y[1])])

            stop = Event("stops", lambda t, y: y[1], -1 if name == "slides_down" else +1)
            return Regime(name, rhs, observe_with(acc), [bottom, top, stop] if mk > 0 or name == "slides_up" else [bottom, top])
        if name == "rolls":
            k = p.k

            def acc(y):
                a = g * math.sin(th) / (1 + k)
                return a, a / self.r

            def rhs(t, y):
                a, alpha = acc(y)
                return np.array([y[1], a, y[3], alpha, 0.0])

            return Regime(name, rhs, observe_with(acc), [bottom, top])
        if name in ("slides_spinning_down", "slides_spinning_up"):  # slip > 0 / slip < 0
            sgn = 1 if name == "slides_spinning_down" else -1
            f = -sgn * mk * self.N  # along +s

            def acc(y):
                return g * math.sin(th) + f / self.m, -f * self.r / self.I

            def rhs(t, y):
                a, alpha = acc(y)
                return np.array([y[1], a, y[3], alpha, mk * self.N * abs(y[1] - y[3] * self.r)])

            grip = Event("grips", lambda t, y: y[1] - y[3] * self.r, -sgn)
            return Regime(name, rhs, observe_with(acc), [bottom, top, grip])
        raise ValueError(name)

    def decide(self, v: float, w: float) -> tuple[str, str]:
        """Which regime starts from this state, and why (the transition rule)."""
        p = self.p
        eps = 1e-9 * max(1.0, abs(v))
        if p.body == "block" or (p.mu_s == 0 and p.mu_k == 0):
            if abs(v) > eps:
                return ("slides_down" if v > 0 else "slides_up"), "it is moving, so kinetic friction opposes the motion"
            c = single_contact(vec(0, -self.W), self.n, self.d, p.mu_s, p.mu_k)
            if c.regime == "holds":
                return "holds", f"friction needed {fmt(c.friction_needed)} N ≤ the most static friction can give, μs·N = {fmt(c.friction_available)} N"
            return "slides_down", f"friction needed {fmt(c.friction_needed)} N > the most static friction can give, μs·N = {fmt(c.friction_available)} N"
        slip = v - w * self.r
        if abs(slip) > eps:
            return ("slides_spinning_down" if slip > 0 else "slides_spinning_up"), "the contact point is slipping, so kinetic friction acts on it"
        if self.th == 0 and abs(v) <= eps:
            return "holds", "on a level surface nothing pulls it along"
        need = p.k / (1 + p.k) * self.pull
        if need <= p.mu_s * self.N * (1 + 1e-12):
            return "rolls", f"rolling needs friction {fmt(need)} N ≤ μs·N = {fmt(p.mu_s * self.N)} N"
        return "slides_spinning_down", f"rolling would need friction {fmt(need)} N > μs·N = {fmt(p.mu_s * self.N)} N, so it slips as it turns"

    def transition(self, regime: Regime, event: str, t: float, y: np.ndarray):
        s, v, phi, w, e_d = y
        if event == "bottom":
            return None, y, "reaches_bottom", f"reaches the bottom of the slope after {fmt(t)} s, moving at {fmt(abs(v))} m/s"
        if event == "top":
            return None, y, "reaches_top", f"slides off the top of the slope after {fmt(t)} s"
        if event == "stops":
            y = y.copy()
            y[1] = 0.0
            name, why = self.decide(0.0, 0.0)
            if name == "holds":
                return self.regime(name), y, "stops", f"stops after {fmt(t)} s and stays: {why}"
            return self.regime(name), y, "reverses", f"stops after {fmt(t)} s, then slides back down: {why}"
        if event == "grips":
            y = y.copy()
            y[3] = y[1] / self.r  # exactly rolling
            name, why = self.decide(y[1], y[3])
            return self.regime(name), y, "starts_rolling" if name == "rolls" else "keeps_slipping", f"at {fmt(t)} s: {why}"
        raise ValueError(event)

    def simulate(self) -> tuple[Timeline, str, str]:
        p = self.p
        v0 = p.initial_speed_m_s
        w0 = v0 / self.r if p.body == "round" else 0.0  # a round body starts rolling with its speed
        name, why = self.decide(v0, w0)
        y0 = np.array([self.start_s, v0, 0.0, w0, 0.0])
        tl = run(self.regime(name), y0, T_MAX, self.transition)
        return tl, name, why


REGIME_TEXT = {
    "holds": "static hold",
    "slides_down": "kinetic sliding",
    "slides_up": "sliding up, slowing",
    "rolls": "rolling without slipping",
    "slides_spinning_down": "sliding while rotating",
    "slides_spinning_up": "sliding while rotating",
}


def start_regime(p: InclineParams) -> str:
    m = Model(p)
    v0 = p.initial_speed_m_s
    return m.decide(v0, v0 / m.r if p.body == "round" else 0.0)[0]


# --- The scene ----------------------------------------------------------------


def solve(p: InclineParams) -> SceneGraph:
    m = Model(p)
    tl, regime0, why0 = m.simulate()
    th, W, N = m.th, m.W, m.N
    body_name = "block" if p.body == "block" else SHAPE_NAME[p.shape]
    regimes_seen = [s.regime for s in tl.segments]

    # Forces, attached to the body (offsets from its centre), shown in the regimes where they act.
    contact_offset = v3(-m.r * m.n)
    forces = [
        ForceRecord(id="W", kind="gravity", body="body", offset=(0, 0, 0), vector=v3(vec(0, -W)), magnitude=W, symbol="W", label="weight", result_id="W"),
        ForceRecord(id="N", kind="normal", body="body", offset=contact_offset, vector=v3(N * m.n), magnitude=N, symbol="N", label="normal force", result_id="N"),
    ]
    friction_by_regime: dict[str, float] = {}
    for name in set(regimes_seen):
        if name == "holds":
            friction_by_regime[name] = -m.pull if m.th > 0 else 0.0
        elif name == "slides_down":
            friction_by_regime[name] = -p.mu_k * N
        elif name == "slides_up":
            friction_by_regime[name] = p.mu_k * N
        elif name == "rolls":
            friction_by_regime[name] = -p.k / (1 + p.k) * m.pull
        elif name == "slides_spinning_down":
            friction_by_regime[name] = -p.mu_k * N
        elif name == "slides_spinning_up":
            friction_by_regime[name] = p.mu_k * N
    for name, f in friction_by_regime.items():
        if abs(f) < 1e-12:
            continue
        static = name in ("holds", "rolls")
        forces.append(
            ForceRecord(
                id=f"f_{name}", kind="friction", body="body", offset=contact_offset, vector=v3(f * m.d), magnitude=abs(f),
                symbol="fₛ" if static else "fₖ", label="static friction" if static else "kinetic friction", regimes=[name], result_id=f"f_{name}",
            )
        )

    # Results: from the solver and the simulation only.
    def q(id, symbol, name, value, unit, note=""):
        return Quantity(id=id, symbol=symbol, name=name, value=value, unit=unit, source="result", note=note)

    a0 = tl.segments[0].states[0].bodies["body"].acceleration @ m.d
    results = [
        q("W", "W", "weight", W, "N"),
        q("W_par", "W∥", "weight along the slope", m.pull, "N"),
        q("W_perp", "W⊥", "weight into the slope", N, "N"),
        q("N", "N", "normal force", N, "N"),
        q("f_max", "μs·N", "most static friction can give", p.mu_s * N, "N"),
        q("a0", "a", "acceleration down the slope, at the start", float(a0), "m/s²"),
    ]
    for name, f in friction_by_regime.items():
        results.append(q(f"f_{name}", "f", f"friction while {REGIME_TEXT[name]}", abs(f), "N"))
    end = tl.segments[-1].states[-1]
    reached = [e for e in tl.events if e.type == "reaches_bottom"]
    if reached:
        results.append(q("t_bottom", "t", "time to reach the bottom", reached[0].time, "s"))
        results.append(q("v_bottom", "v", "speed at the bottom", float(np.linalg.norm(reached[0].pre_state.bodies["body"].velocity)), "m/s"))
    stops = [e for e in tl.events if e.type in ("stops", "reverses")]
    if stops:
        results.append(q("t_stop", "t", "time until it stops", stops[0].time, "s"))
        results.append(q("d_stop", "d", "distance before it stops", abs(float(stops[0].pre_state.bodies["body"].position @ m.d - m.centre(m.start_s) @ m.d)), "m"))

    # Where the regime would change: the solver's boundary search over the angle.
    def regime_at(angle):
        return start_regime(p.model_copy(update={"angle_deg": angle}))

    if p.initial_speed_m_s == 0 and (p.mu_s > 0):
        # a round body only "holds" on level ground: search from just above it for roll vs slip
        crit = boundary(regime_at, 0.0 if p.body == "block" else 1e-3, 80.0)
    else:
        crit = None
    threshold = ""
    if crit is not None:
        results.append(q("angle_crit", "θ*", "angle where the regime changes", crit, "°"))
        if p.body == "block":
            threshold = f"holds up to θ = {fmt(crit)}°, slides above it (tan θ* = μs)"
        else:
            threshold = f"rolls without slipping up to θ = {fmt(crit)}°, slips above it"

    inputs = [
        Quantity(id="mass_kg", symbol="m", name="mass", value=p.mass_kg, unit="kg", source="input"),
        Quantity(id="angle_deg", symbol="θ", name="slope angle", value=p.angle_deg, unit="°", source="input"),
        Quantity(id="mu_s", symbol="μs", name="static friction coefficient", value=p.mu_s, unit="", source="input"),
        Quantity(id="mu_k", symbol="μk", name="kinetic friction coefficient", value=p.mu_k, unit="", source="input"),
        Quantity(id="g", symbol="g", name="gravity", value=p.g, unit="m/s²", source="input"),
        Quantity(id="slope_length_m", symbol="L", name="slope length", value=p.slope_length_m, unit="m", source="input"),
        Quantity(id="initial_speed_m_s", symbol="v₀", name="starting speed down the slope", value=p.initial_speed_m_s, unit="m/s", source="input"),
    ]

    steps = worked_steps(p, m, regime0, why0, tl, friction_by_regime, results)
    lesson = build_lesson(p, steps, regime0, tl)

    # Validation, on every solution.
    checks: list[Check] = [energy_drift(tl, 1e-7)]
    checks.append(residual(tl, "stays on the surface", lambda s: float((s.bodies["body"].position - m.frame.origin) @ m.n - m.r), 1e-9))
    checks.append(no_penetration(tl, "never sinks into the surface", lambda s: float((s.bodies["body"].position - m.frame.origin) @ m.n - m.r), tol=1e-9, samples=400))
    if "holds" in regimes_seen and m.th > 0:
        fh = friction_by_regime["holds"]
        net = vec(0, -W) + N * m.n + fh * m.d
        checks.append(Check("ΣF = 0 while holding", float(np.linalg.norm(net)) <= 1e-9 * W, float(np.linalg.norm(net)) / W, 1e-9))

    # Physical and visual layers.
    L, H = p.slope_length_m, p.slope_length_m * math.sin(th)
    run_x = L * math.cos(th)
    objects = [
        PhysicalObject(id="ground", type="ground", position=(run_x / 2, 0, 0), dimensions={"width": run_x + 2.5 * L, "depth": 1.5 * L}),
        PhysicalObject(id="slope", type="incline", position=(0, 0, 0), dimensions={"length": L, "angle_deg": p.angle_deg, "depth": max(0.5 * L, 6 * p.size), "run": run_x, "height": H, "lead": 0.8 * p.size}, label="slope"),
        PhysicalObject(
            id="body", type="block" if p.body == "block" else "ball", position=v3(m.centre(m.start_s)), orientation=tuple(float(x) for x in m.frame.quaternion) if p.body == "block" else (1.0, 0, 0, 0),
            dimensions={"side": p.size} if p.body == "block" else {"radius": p.size}, mass=p.mass_kg, dynamic=True, label=body_name,
        ),
    ]
    constraints = [ConstraintRecord(id="contact", type="contact", bodies=["body", "slope"], point=v3(m.centre(m.start_s) - m.r * m.n), normal=v3(m.n), label="contact")]
    size = max(L, H, run_x)
    displays, npm = force_display(forces, size)
    visual = VisualLayer(
        objects=[
            VisualObject(id="ground", geometry="plane", material="graphite"),
            VisualObject(id="slope", geometry="wedge", material="aluminium_brushed"),
            VisualObject(id="body", geometry="rounded_box" if p.body == "block" else "sphere", material="anodized_blue" if p.body == "block" else "rubber_orange"),
        ],
        forces=displays,
        newtons_per_metre=npm,
        bounds=((-0.4 * L, 0.0, -0.5 * L), (run_x + 0.4 * L, H + 0.5 * L, 0.5 * L)),
    )
    regime_model = RegimeModel(name=REGIME_TEXT[regime0], reason=why0, threshold=threshold)
    return SceneGraph(
        family="incline",
        title=f"A {fmt_in(p.mass_kg)} kg {body_name} on a {fmt_in(p.angle_deg)}° slope",
        frames=[frame_model(m.frame, "along the slope")],
        physical=PhysicalLayer(objects=objects, forces=forces, constraints=constraints),
        visual=visual,
        educational=EducationalLayer(
            inputs=inputs, results=results, steps=steps, regime=regime_model, lesson=lesson, predictions=predictions(p, regime0),
            decompositions=[
                Decomposition(
                    force="W", frame="incline",
                    components=[Component(axis="x", result_id="W_par", symbol="W∥ = mg·sinθ"), Component(axis="y", result_id="W_perp", symbol="W⊥ = mg·cosθ")],
                    angle_symbol="θ", angle_result_id="angle_deg",
                )
            ],
        ),
        timeline=timeline_model(tl),
        checks=check_models(checks),
    )


def worked_steps(p, m, regime0, why0, tl, friction_by_regime, results) -> list[Step]:
    th = p.angle_deg
    W, N = m.W, m.N
    f_force = next((f"f_{s.regime}" for s in tl.segments if abs(friction_by_regime.get(s.regime, 0.0)) > 1e-12), None)
    fbd_show = ["W", "N"] + ([f_force] if f_force else [])
    steps = [
        Step(
            id="fbd", title="Free-body diagram",
            text="Three forces act: the weight, straight down; the normal force, out of the surface; and friction, along the surface." if f_force
            else "Two forces act: the weight, straight down, and the normal force, out of the surface. There is no friction here.",
            equation="W = m·g", substituted=f"W = {fmt_in(p.mass_kg)} × {fmt_in(p.g)} = {fmt(W)} N", result_ids=["W"], show=fbd_show,
        ),
        Step(
            id="axes", title="Axes along the slope",
            text="Tilt the axes to match the slope: x down the slope, y out of it. Then the weight splits into two parts.",
            equation="W∥ = m·g·sinθ,  W⊥ = m·g·cosθ",
            substituted=f"W∥ = {fmt(W)} × sin {fmt_in(th)}° = {fmt(m.pull)} N,  W⊥ = {fmt(W)} × cos {fmt_in(th)}° = {fmt(N)} N",
            result_ids=["W_par", "W_perp"], show=["W"],
        ),
        Step(
            id="normal", title="Nothing moves into the surface",
            text="The body doesn't sink into the slope or lift off it, so the forces across it balance.",
            equation="N = W⊥ = m·g·cosθ", substituted=f"N = {fmt(N)} N", result_ids=["N"], show=["N", "W"],
        ),
    ]
    if p.body == "block":
        if p.initial_speed_m_s == 0:
            holds = regime0 == "holds"
            steps.append(
                Step(
                    id="friction", title="Can friction hold it?",
                    text=("To stay still, friction has to cancel the pull down the slope. Static friction can give at most μs·N. "
                          + ("That's enough, so it stays put." if holds else "That's not enough, so it slides.")),
                    equation="needed: W∥   vs   available: μs·N",
                    substituted=f"needed {fmt(m.pull)} N {'≤' if holds else '>'} available {fmt_in(p.mu_s)} × {fmt(N)} = {fmt(p.mu_s * N)} N",
                    result_ids=["W_par", "f_max"], show=["contact"] + ([f_force] if f_force else []),
                )
            )
        if regime0 != "holds" or len(tl.segments) > 1:
            first_moving = next(s.regime for s in tl.segments if s.regime != "holds")
            if first_moving == "slides_down":
                steps.append(
                    Step(
                        id="newton", title="Newton's second law along the slope",
                        text="Once it slides, friction is kinetic: μk·N, pointing up the slope, against the motion.",
                        equation="m·a = m·g·sinθ − μk·N  →  a = g(sinθ − μk·cosθ)",
                        substituted=f"a = {fmt_in(p.g)} × (sin {fmt_in(th)}° − {fmt_in(p.mu_k)} × cos {fmt_in(th)}°) = {fmt(p.g * (math.sin(m.th) - p.mu_k * math.cos(m.th)))} m/s²",
                        result_ids=["a0"], show=["W", "f_slides_down"] if "slides_down" in friction_by_regime else ["W"],
                    )
                )
            elif first_moving == "slides_up":
                steps.append(
                    Step(
                        id="newton", title="Newton's second law along the slope",
                        text="Pushed up the slope, it slows down: gravity's part and kinetic friction both point down the slope.",
                        equation="a = g(sinθ + μk·cosθ), down the slope",
                        substituted=f"a = {fmt_in(p.g)} × (sin {fmt_in(th)}° + {fmt_in(p.mu_k)} × cos {fmt_in(th)}°) = {fmt(p.g * (math.sin(m.th) + p.mu_k * math.cos(m.th)))} m/s²",
                        result_ids=["a0"], show=["W", "f_slides_up"],
                    )
                )
    else:
        k = p.k
        rolls = regime0 == "rolls"
        steps.append(
            Step(
                id="rolling", title="Rolling: turning as well as moving",
                text=(f"A {SHAPE_NAME[p.shape]} also has to spin up. Friction at the contact supplies the turning, so less of the pull is left to speed it along the slope. "
                      f"For this shape I = {fmt(k)}·m·r²."),
                equation="a = g·sinθ / (1 + I/(m·r²))", substituted=f"a = {fmt_in(p.g)} × sin {fmt_in(th)}° / (1 + {fmt(k)}) = {fmt(p.g * math.sin(m.th) / (1 + k))} m/s²",
                result_ids=["a0"] if rolls else [], show=["W", "f_rolls"] if "rolls" in friction_by_regime else ["W"],
            )
        )
        need = k / (1 + k) * m.pull
        steps.append(
            Step(
                id="grip", title="Is there enough grip to roll?",
                text="Rolling without slipping needs a certain friction. If static friction can't give it, the ball slips as it turns." + (" Here it can." if rolls else " Here it can't."),
                equation="needed: (I/(m·r²))/(1 + I/(m·r²))·m·g·sinθ   vs   available: μs·N",
                substituted=f"needed {fmt(need)} N {'≤' if rolls else '>'} available {fmt(p.mu_s * N)} N",
                result_ids=["f_max"], show=["contact"],
            )
        )
        if not rolls and regime0.startswith("slides_spinning"):
            steps.append(
                Step(
                    id="slipping", title="Sliding while rotating",
                    text="Kinetic friction μk·N slows the sliding and speeds up the spin, both at once.",
                    equation="a = g(sinθ − μk·cosθ),  α = μk·N·r / I",
                    substituted=f"a = {fmt(p.g * (math.sin(m.th) - p.mu_k * math.cos(m.th)))} m/s²",
                    result_ids=["a0"], show=["W", "f_slides_spinning_down"],
                )
            )
    steps = [s.model_copy(update=_tex(s.id, p, m, regime0)) for s in steps]
    for e in tl.events:
        steps.append(Step(id=f"event_{e.id}", title=e.type.replace("_", " ").capitalize(), text=f"The simulation: it {e.description}.", show=["body"]))
    return steps


def _tex(step_id: str, p, m, regime0: str) -> dict:
    """TeX versions of a step's equation and its numbers, for the typeset panels (same values as the text)."""
    th, W, N, g = fmt_in(p.angle_deg), m.W, m.N, fmt_in(p.g)
    deg = r"^\circ"
    unit = lambda u: r"\,\mathrm{" + u + "}"  # noqa: E731
    k = p.k
    table = {
        "fbd": (r"W = m g", rf"W = {fmt_in(p.mass_kg)} \times {g} = {fmt(W)}{unit('N')}"),
        "axes": (
            r"W_{\parallel} = m g \sin\theta, \quad W_{\perp} = m g \cos\theta",
            rf"W_{{\parallel}} = {fmt(W)} \sin {th}{deg} = {fmt(m.pull)}{unit('N')}, \quad W_{{\perp}} = {fmt(N)}{unit('N')}",
        ),
        "normal": (r"N = W_{\perp} = m g \cos\theta", rf"N = {fmt(N)}{unit('N')}"),
        "friction": (
            r"W_{\parallel} \;\; \text{vs} \;\; \mu_s N",
            rf"{fmt(m.pull)}{unit('N')} \; {r'\le' if regime0 == 'holds' else '>'} \; {fmt_in(p.mu_s)} \times {fmt(N)} = {fmt(p.mu_s * N)}{unit('N')}",
        ),
        "rolling": (
            r"a = \dfrac{g \sin\theta}{1 + I/(m r^2)}",
            rf"a = \dfrac{{{g} \sin {th}{deg}}}{{1 + {fmt(k)}}} = {fmt(p.g * math.sin(m.th) / (1 + k))}{unit('m/s^2')}",
        ),
        "grip": (
            r"\tfrac{k}{1+k}\, m g \sin\theta \;\; \text{vs} \;\; \mu_s N",
            rf"{fmt(k / (1 + k) * m.pull)}{unit('N')} \; {r'\le' if regime0 == 'rolls' else '>'} \; {fmt(p.mu_s * N)}{unit('N')}",
        ),
        "slipping": (
            r"a = g(\sin\theta - \mu_k \cos\theta), \quad \alpha = \dfrac{\mu_k N r}{I}",
            rf"a = {fmt(p.g * (math.sin(m.th) - p.mu_k * math.cos(m.th)))}{unit('m/s^2')}",
        ),
    }
    if step_id == "newton":
        up = p.initial_speed_m_s < 0 and regime0 == "slides_up"
        sign = "+" if up else "-"
        a = p.g * (math.sin(m.th) + (1 if up else -1) * p.mu_k * math.cos(m.th))
        return {
            "equation_tex": (r"m a = m g \sin\theta " + sign + r" \mu_k N \;\Rightarrow\; a = g(\sin\theta " + sign + r" \mu_k \cos\theta)"),
            "substituted_tex": rf"a = {g}(\sin {th}{deg} {sign} {fmt_in(p.mu_k)} \cos {th}{deg}) = {fmt(a)}{unit('m/s^2')}",
        }
    if step_id in table:
        eq, sub = table[step_id]
        return {"equation_tex": eq, "substituted_tex": sub}
    return {}


def build_lesson(p, steps: list[Step], regime0: str, tl) -> list[dict]:
    L = LessonBuilder()
    by = {s.id: s for s in steps}
    L.add("show_scene", say=f"Here's the slope, at {fmt_in(p.angle_deg)} degrees.", view="overview", duration=1.2)
    L.add("focus", "body", view="object_focus", duration=1.0)
    L.add("grow_force", "W", say=by["fbd"].text, duration=1.2)
    L.add("grow_force", "N", duration=0.8)
    for f in by["fbd"].show[2:]:
        L.add("grow_force", f, duration=0.8)
    L.add("buddy_trace", "W", duration=0.5)
    L.add("decompose", "W", say=by["axes"].text, frame="incline", view="force_focus", duration=1.8)
    L.add("show_equation", "axes", duration=1.2)
    L.add("show_equation", "normal", say=by["normal"].text, duration=1.2)
    for sid in ("friction", "grip"):
        if sid in by:
            L.add("buddy_point", "contact", duration=0.5)
            L.add("highlight_contact", "contact", say=by[sid].text, view="contact_focus", duration=1.2)
            L.add("show_equation", sid, duration=1.5)
    for sid in ("newton", "rolling", "slipping"):
        if sid in by:
            L.add("show_equation", sid, say=by[sid].text, duration=1.5)
            L.add("show_answer", "a0", duration=1.0)
    if any(s.regime != "holds" for s in tl.segments):
        L.add("show_scene", view="overview", duration=0.8)
        L.add("play_motion", say="Now watch it go.", speed=0.5, duration=0.5)
        for e in tl.events:
            L.add("say", say=f"It {e.description}.", clock="event", on_event=e.id, duration=1.5)
    else:
        L.add("say", say="So it stays exactly where it is.", duration=1.2)
    return L.dump()


def predictions(p: InclineParams, regime0: str) -> list[dict]:
    if p.initial_speed_m_s != 0:
        return []
    if p.body == "block":
        return [{
            "id": "slides", "question": "Before we run it: will the block slide down?",
            "choices": [{"id": "yes", "label": "Yes, it slides"}, {"id": "no", "label": "No, friction holds it"}],
            "answer": "no" if regime0 == "holds" else "yes",
        }]
    return [{
        "id": "rolls", "question": "Before we run it: will it roll without slipping?",
        "choices": [{"id": "yes", "label": "Yes, it rolls"}, {"id": "no", "label": "No, it slips as it turns"}],
        "answer": "yes" if regime0 == "rolls" else "no",
    }]


# --- Comparing two runs (the ghost card) ------------------------------------------


def compare(old_p: InclineParams, old: SceneGraph, new_p: InclineParams, new: SceneGraph) -> dict:
    """What changed between two solutions, written by code: inputs, regime, key values, and why."""
    changed = [
        {"id": q.id, "symbol": q.symbol, "from": o.value, "to": q.value, "unit": q.unit}
        for q, o in zip(new.educational.inputs, old.educational.inputs)
        if o.value != q.value
    ]
    keys = ["W_par", "f_max", "N", "a0", "t_bottom", "v_bottom"]
    olds = {q.id: q for q in old.educational.results}
    news = {q.id: q for q in new.educational.results}
    values = [
        {"id": k, "symbol": news[k].symbol, "name": news[k].name, "from": olds[k].value if k in olds else None, "to": news[k].value, "unit": news[k].unit}
        for k in keys if k in news and (k not in olds or olds[k].value != news[k].value)
    ]
    r_old, r_new = old.educational.regime, new.educational.regime
    if r_old.name != r_new.name:
        reason = f"The regime changed from {r_old.name} to {r_new.name}: {r_new.reason}."
        if r_new.threshold:
            reason += f" It {r_new.threshold}."
    else:
        reason = f"Still {r_new.name}: {r_new.reason}."
    return {"inputs": changed, "regime": {"from": r_old.name, "to": r_new.name}, "values": values, "reason": reason}


# --- Reading a problem -------------------------------------------------------------


def from_spec(spec: InclineSpec) -> tuple[InclineParams, list[str], list[str]]:
    from units import to_si_angle, to_si_length, to_si_mass, to_si_speed

    given: dict = {}
    from_problem: list[str] = []
    if spec.body in ("ball", "hollow_ball", "cylinder", "ring"):
        given["body"] = "round"
        given["shape"] = {"ball": "solid_sphere", "hollow_ball": "hollow_sphere", "cylinder": "solid_cylinder", "ring": "ring"}[spec.body]
    if spec.mass:
        given["mass_kg"] = to_si_mass(spec.mass)
        from_problem.append("mass_kg")
    if spec.angle:
        given["angle_deg"] = to_si_angle(spec.angle)
        from_problem.append("angle_deg")
    if spec.frictionless:
        given["mu_s"] = given["mu_k"] = 0.0
        from_problem += ["mu_s", "mu_k"]
    else:
        if spec.mu_s is not None:
            given["mu_s"] = spec.mu_s
            from_problem.append("mu_s")
        if spec.mu_k is not None:
            given["mu_k"] = spec.mu_k
            from_problem.append("mu_k")
        if "mu_s" in given and "mu_k" not in given:
            given["mu_k"] = min(given["mu_s"], InclineParams().mu_k)
        if "mu_k" in given and "mu_s" not in given:
            given["mu_s"] = max(given["mu_k"], InclineParams().mu_s)
    if spec.slope_length:
        given["slope_length_m"] = to_si_length(spec.slope_length)
        from_problem.append("slope_length_m")
    if spec.initial_speed:
        v = abs(to_si_speed(spec.initial_speed))
        given["initial_speed_m_s"] = -v if spec.initial_direction == "up" else v
        from_problem.append("initial_speed_m_s")
    params = InclineParams(**given)
    assumed = [f for f in ("mass_kg", "angle_deg", "mu_s", "mu_k", "g", "slope_length_m", "initial_speed_m_s") if f not in from_problem]
    return params, from_problem, assumed


FRICTIONLESS_WORDS = re.compile(r"\b(frictionless|smooth|no friction|without friction|negligible friction|ignore friction)\b", re.I)


def check_text(spec: InclineSpec, text: str) -> tuple[InclineSpec, list[str]]:
    """Frictionless only if the problem says so: a yes/no claim can't be checked like a number."""
    if spec.frictionless and not FRICTIONLESS_WORDS.search(text):
        return spec.model_copy(update={"frictionless": False}), ["frictionless"]
    return spec, []


FAMILY = Family(
    name="incline",
    title="Incline",
    description="A block or a ball on a slope, with static and kinetic friction: does it hold, slide or roll, and how fast?",
    examples=(
        "A 5 kg block rests on a 30° incline. The coefficients of friction are μs = 0.4 and μk = 0.3. Does it slide, and what is its acceleration?",
        "A solid ball rolls from rest down a 20° slope 3 m long. How fast is it going at the bottom?",
        "A 2 kg box is pushed up a 25° ramp at 4 m/s. μk = 0.2, μs = 0.5. How far does it go before stopping, and does it slide back?",
    ),
    spec=InclineSpec,
    params=InclineParams,
    from_spec=from_spec,
    solve=solve,
    fields=(
        InputField("body", "Body", "", 0, 0, 0, (("block", "Block"), ("round", "Ball")), group="Object"),
        InputField("mass_kg", "Mass m", "kg", 0.1, 100, 0.1, group="Physical parameters"),
        InputField("angle_deg", "Slope angle θ", "°", 0, 80, 0.5, group="Physical parameters"),
        InputField("slope_length_m", "Slope length L", "m", 0.5, 20, 0.1, group="Physical parameters"),
        InputField("mu_s", "Static friction μs", "", 0, 1.5, 0.01, group="Friction"),
        InputField("mu_k", "Kinetic friction μk", "", 0, 1.5, 0.01, group="Friction"),
        InputField("initial_speed_m_s", "Starting speed v₀ (down +)", "m/s", -10, 10, 0.1, group="Initial conditions"),
    ),
    compare=compare,
    reader_check=check_text,
    sections=("mechanics.forces.inclines", "mechanics.forces.friction", "mechanics.newtons_laws.free_body", "mechanics.newtons_laws.second_law", "rotation.rotational_dynamics.rolling", "tools.vectors.vector_basics"),
    reader_guide="""Fields:
- body: "block" for a block, box, crate, sled or any object that slides; "ball" for a solid ball, sphere or marble that rolls; \
"hollow_ball", "cylinder" or "ring" when the problem says so; otherwise "unspecified".
- mass: {value, unit} (kg, g, lbm, slug) or null.
- angle: the slope's angle from the horizontal, {value, unit} (deg, rad) or null.
- mu_s, mu_k: the coefficients of static and kinetic friction, as plain numbers, or null if not given.
- frictionless: true only if the problem says frictionless or smooth.
- slope_length: the distance along the slope, {value, unit} (m, cm, mm, km, ft, in) or null.
- initial_speed: a starting speed along the slope, {value, unit} (m/s, cm/s, km/h, ft/s, mph) or null. \
"from rest" means null.
- initial_direction: "up" if it is pushed or launched up the slope, "down" if down it, else "unspecified".""",
    reader_examples=(
        (
            "A 12 kg crate sits on a ramp inclined at 15 degrees. The coefficient of static friction is 0.35 and of kinetic "
            "friction 0.25. Will the crate slip?",
            InclineSpec(body="block", mass={"value": 12, "unit": "kg"}, angle={"value": 15, "unit": "deg"}, mu_s=0.35, mu_k=0.25),
        ),
        (
            "A solid sphere is released from rest at the top of a 2 m long ramp tilted at 0.3 rad. Find its speed at the bottom.",
            InclineSpec(body="ball", angle={"value": 0.3, "unit": "rad"}, slope_length={"value": 2, "unit": "m"}),
        ),
    ),
)
