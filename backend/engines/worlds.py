"""Same experiment, different worlds: weigh a block, drop a ball, swing a pendulum or jump, on four worlds at once.

Every number is computed here, from NASA's data for each world (NSSDC planetary fact sheets):
  g = GM / R²        the pull at the surface (equator), from the world's GM and equatorial radius
and then, for each experiment,
  weight   W = m·g                  (a block of mass m hanging on a spring balance)
  fall     t = √(2h/g), v = √(2gh)  (a ball dropped from height h, no air)
  pendulum T = 2π√(L/g)             (small swings of a pendulum of length L)
  jump     h = v₀²/2g, t = 2v₀/g    (the same push off the ground everywhere: v₀ from a jump of h₀ on Earth)

Checks: the effective gravity a scale would feel at the equator, g·(1 + 3/2·J₂) − ω²R (with the world's
flattening J₂ and its spin ω), must match NASA's tabulated gravity within the table's rounding; each motion is
integrated numerically and must agree with its formula.
"""

import math
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field
from scipy.integrate import solve_ivp

from .base import Engine, Slider
from .figure import Animation, Axes, Circle, Figure, FigureCheck, Line, Polygon, Readout, Text

G = 6.67430e-11  # m³ kg⁻¹ s⁻², CODATA 2018 (as NSSDC uses)
G_EARTH = 9.80665  # standard gravity, only for "feels like" comparisons

# NSSDC planetary fact sheets: GM (km³/s²), equatorial radius (km), J₂, sidereal rotation (h),
# and the fact table's "Gravity" (m/s², equatorial, including rotation; 1-bar level for the giants).
WORLDS: dict[str, dict] = {
    "mercury": {"name": "Mercury", "gm": 22031.8, "r_eq": 2440.5, "j2": 50.3e-6, "rot_h": 1407.6, "g_table": 3.7},
    "venus": {"name": "Venus", "gm": 324858.6, "r_eq": 6051.8, "j2": 4.458e-6, "rot_h": 5832.5, "g_table": 8.9},
    "earth": {"name": "Earth", "gm": 398600.4, "r_eq": 6378.1, "j2": 1082.63e-6, "rot_h": 23.9345, "g_table": 9.8},
    "moon": {"name": "the Moon", "gm": 4902.8, "r_eq": 1738.1, "j2": 202.7e-6, "rot_h": 655.72, "g_table": 1.6},
    "mars": {"name": "Mars", "gm": 42828.4, "r_eq": 3396.2, "j2": 1960.45e-6, "rot_h": 24.6229, "g_table": 3.7},
    "jupiter": {"name": "Jupiter", "gm": 126686534.0, "r_eq": 71492.0, "j2": 14736e-6, "rot_h": 9.9250, "g_table": 23.1},
    "saturn": {"name": "Saturn", "gm": 37931187.0, "r_eq": 60268.0, "j2": 16298e-6, "rot_h": 10.656, "g_table": 9.0},
    "uranus": {"name": "Uranus", "gm": 5793939.0, "r_eq": 25559.0, "j2": 3343.43e-6, "rot_h": 17.24, "g_table": 8.7},
    "neptune": {"name": "Neptune", "gm": 6836529.0, "r_eq": 24764.0, "j2": 3411e-6, "rot_h": 16.11, "g_table": 11.0},
    "pluto": {"name": "Pluto", "gm": 869.6, "r_eq": 1188.3, "j2": 0.0, "rot_h": 153.29, "g_table": 0.6},
}
WorldKey = Literal["mercury", "venus", "earth", "moon", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"]
ORDER = list(WORLDS)  # the scene identifies a world by its index in this list


class WorldsParams(BaseModel):
    experiment: Literal["weight", "fall", "pendulum", "jump"] = "weight"
    w1: WorldKey = "earth"
    w2: WorldKey = "moon"
    w3: WorldKey = "mars"
    w4: WorldKey = "jupiter"
    mass: float = Field(10.0, gt=0, le=200)  # kg, the block on the spring balance
    height: float = Field(2.0, gt=0.05, le=50)  # m, the drop
    length: float = Field(1.0, gt=0.05, le=20)  # m, the pendulum
    jump: float = Field(0.5, gt=0.05, le=2)  # m, how high the same push takes you on Earth


def surface_g(key: str) -> float:
    w = WORLDS[key]
    return w["gm"] * 1e9 / (w["r_eq"] * 1e3) ** 2


def effective_g(key: str) -> float:
    """What a scale at the equator feels: the pull, a little more from the bulge (J₂), less the spin."""
    w = WORLDS[key]
    r = w["r_eq"] * 1e3
    omega = 2 * math.pi / (w["rot_h"] * 3600)
    return surface_g(key) * (1 + 1.5 * w["j2"]) - omega**2 * r


def mass_kg(key: str) -> float:
    return WORLDS[key]["gm"] * 1e9 / G


def _fall_time(g: float, h: float) -> tuple[float, float]:
    """Integrate y'' = −g from height h until it lands: (time, speed)."""

    def land(t, y):
        return y[0]

    land.terminal, land.direction = True, -1
    sol = solve_ivp(lambda t, y: [y[1], -g], (0, 100 * math.sqrt(2 * h / g)), [h, 0.0], method="DOP853", rtol=1e-12, atol=1e-12, events=land)
    return float(sol.t_events[0][-1]), float(abs(sol.y_events[0][-1][1]))


def _pendulum_period(g: float, length: float, amp: float = math.radians(2)) -> float:
    """Integrate θ'' = −(g/L)·sin θ from a small release and time a full swing (twice turn to turn)."""

    def turn(t, y):
        return y[1]

    turn.direction = 1  # θ' crosses zero going up: the bob at its far side
    t_small = 2 * math.pi * math.sqrt(length / g)
    sol = solve_ivp(lambda t, y: [y[1], -(g / length) * math.sin(y[0])], (0, 1.6 * t_small), [amp, 0.0], method="DOP853", rtol=1e-12, atol=1e-13, events=turn)
    ev = [t for t in sol.t_events[0] if t > 1e-6]
    return 2 * ev[0]


def solve_worlds(p: WorldsParams) -> Figure:
    keys = [p.w1, p.w2, p.w3, p.w4]
    gs = [surface_g(k) for k in keys]
    readouts: list[Readout] = []
    checks: list[FigureCheck] = []
    results: list[dict] = []
    v0 = math.sqrt(2 * surface_g("earth") * p.jump)  # the same push everywhere
    for i, (k, g) in enumerate(zip(keys, gs), start=1):
        w = WORLDS[k]
        eff = effective_g(k)
        tol = 0.051 + 0.005 * w["g_table"]  # the table gives one decimal place
        checks.append(FigureCheck(name=f"{w['name']}: g·(1 + 3/2·J₂) − ω²R matches NASA's measured gravity", ok=abs(eff - w["g_table"]) <= tol, value=abs(eff - w["g_table"]), tolerance=tol, detail=f"{eff:.3f} vs {w['g_table']} m/s²"))
        r: dict = {"key": k, "name": w["name"], "g": g}
        if p.experiment == "weight":
            r["value"] = p.mass * g
            r["feels"] = p.mass * g / G_EARTH
        elif p.experiment == "fall":
            t, v = _fall_time(g, p.height)
            t_f, v_f = math.sqrt(2 * p.height / g), math.sqrt(2 * g * p.height)
            err = abs(t - t_f) / t_f
            checks.append(FigureCheck(name=f"{w['name']}: integrated fall lands at t = √(2h/g)", ok=err < 1e-9, value=err, tolerance=1e-9))
            r["value"], r["speed"] = t_f, v_f
        elif p.experiment == "pendulum":
            t_f = 2 * math.pi * math.sqrt(p.length / g)
            t_num = _pendulum_period(g, p.length)
            err = abs(t_num - t_f) / t_f
            checks.append(FigureCheck(name=f"{w['name']}: integrated small swing has period 2π√(L/g)", ok=err < 1e-4, value=err, tolerance=1e-4, detail="2° release"))
            r["value"] = t_f
        else:
            h = v0 * v0 / (2 * g)
            t_up, _ = _fall_time(g, h)  # coming down from the top takes as long as going up
            air = 2 * v0 / g
            err = abs(2 * t_up - air) / air
            checks.append(FigureCheck(name=f"{w['name']}: integrated jump lands after 2v₀/g", ok=err < 1e-9, value=err, tolerance=1e-9))
            r["value"], r["air"] = h, air
        results.append(r)
        readouts.append(Readout(id=f"g{i}", label=f"gravity on {w['name']}, g = GM/R²", value=g, unit="m/s²", source="result"))

    # the experiment's own readouts
    labels = {
        "weight": ("weight of the {m:g} kg block on {n}", "N"),
        "fall": ("time to fall {h:g} m on {n}", "s"),
        "pendulum": ("time for one full swing of a {L:g} m pendulum on {n}", "s"),
        "jump": ("height of the same jump on {n}", "m"),
    }
    lab, unit = labels[p.experiment]
    for i, r in enumerate(results, start=1):
        readouts.append(Readout(id=f"r{i}", label=lab.format(m=p.mass, h=p.height, L=p.length, n=r["name"]), value=r["value"], unit=unit, source="result"))
        if p.experiment == "weight":
            readouts.append(Readout(id=f"f{i}", label=f"on {r['name']} it feels like lifting, on Earth", value=r["feels"], unit="kg", source="result"))
        elif p.experiment == "fall":
            readouts.append(Readout(id=f"v{i}", label=f"landing speed on {r['name']}", value=r["speed"], unit="m/s", source="result"))
        elif p.experiment == "jump":
            readouts.append(Readout(id=f"a{i}", label=f"time in the air on {r['name']}", value=r["air"], unit="s", source="result"))
    # each world's mass and size against Earth's: the reason the pull differs
    for i, k in enumerate(keys, start=1):
        readouts.append(Readout(id=f"M{i}", label=f"mass of {WORLDS[k]['name']}, in Earths", value=mass_kg(k) / mass_kg("earth"), unit="", source="result"))
        readouts.append(Readout(id=f"R{i}", label=f"radius of {WORLDS[k]['name']}, in Earths", value=WORLDS[k]["r_eq"] / WORLDS["earth"]["r_eq"], unit="", source="result"))
    if p.experiment == "weight":
        readouts.insert(0, Readout(id="mass", label="mass of the block (the same everywhere)", value=p.mass, unit="kg", source="input"))
    elif p.experiment == "fall":
        readouts.insert(0, Readout(id="height", label="drop height", value=p.height, unit="m", source="input"))
    elif p.experiment == "pendulum":
        readouts.insert(0, Readout(id="length", label="pendulum length", value=p.length, unit="m", source="input"))
    else:
        readouts.insert(0, Readout(id="jump", label="jump height on Earth (sets the push)", value=p.jump, unit="m", source="input"))
        readouts.insert(1, Readout(id="v0", label="take-off speed, the same everywhere", value=v0, unit="m/s", source="result"))

    # a 2D figure: one column per world, a bar for the result, and the motion where there is one
    vals = [r["value"] for r in results]
    top = max(vals)
    layers: list = [Line(points=[(-0.6, 0.0), (4.6, 0.0)], role="surface", width=2)]
    for i, r in enumerate(results):
        x = i * 1.33
        hgt = 2.0 * r["value"] / top
        layers.append(Polygon(points=[(x - 0.3, 0.0), (x + 0.3, 0.0), (x + 0.3, hgt), (x - 0.3, hgt)], role="body"))
        layers.append(Text(at=(x, -0.18), text=r["name"].replace("the ", "").capitalize(), role="label"))
        fmt = f"{r['value']:.3g} {unit}"
        layers.append(Text(at=(x, hgt + 0.12), text=fmt, role="label"))
        layers.append(Circle(id=f"ball{i}", center=(x, 2.4), r=7, px=True, role="particle"))
    frames, tt = [], []
    span = {"weight": 1.0, "fall": max(vals), "pendulum": max(vals), "jump": max(r.get("air", 1.0) for r in results)}[p.experiment]
    for t in np.linspace(0, span, 120):
        f = {}
        for i, r in enumerate(results):
            x = i * 1.33
            if p.experiment == "fall":
                s = min(1.0, (t / r["value"]) ** 2)
                f[f"ball{i}"] = [(x, 2.4 - 2.3 * s)]
            elif p.experiment == "pendulum":
                f[f"ball{i}"] = [(x + 0.3 * math.sin(2 * math.pi * t / r["value"]), 2.4)]
            elif p.experiment == "jump":
                tt_ = min(t, r["air"])
                y = v0 * tt_ - 0.5 * r["g"] * tt_ * tt_
                f[f"ball{i}"] = [(x, 0.1 + 2.0 * y / max(x2["value"] for x2 in results))]
            else:
                f[f"ball{i}"] = [(x, 2.4)]
        frames.append(f)
        tt.append(float(t))
    names = ", ".join(r["name"] for r in results)
    what = {"weight": f"the same {p.mass:g} kg block weighed", "fall": f"the same ball dropped {p.height:g} m", "pendulum": f"the same {p.length:g} m pendulum", "jump": "the same jump"}[p.experiment]
    return Figure(
        engine="worlds",
        title="Same experiment, different worlds",
        caption=f"{what.capitalize()} on {names}.",
        axes=Axes(x_label="", y_label="", x_unit="", y_unit="", bounds=((-0.8, -0.5), (4.8, 2.8)), equal=False, grid=False, show_axes=False),
        layers=layers,
        animation=Animation(t=tt, frames=frames, loop=True) if p.experiment != "weight" else None,
        readouts=readouts,
        checks=checks,
        notes=[
            "World data: NASA NSSDC planetary fact sheets (GM, equatorial radius, J₂, rotation; the giants at the 1-bar level).",
            "g = GM/R² at the equator, without the world's spin. No air resistance.",
        ],
    )


_W = tuple((k, WORLDS[k]["name"].replace("the ", "").capitalize()) for k in ORDER)
ENGINE = Engine(
    name="worlds",
    title="Same experiment, different worlds",
    description="Weigh a block, drop a ball, swing a pendulum or jump, on four worlds side by side.",
    sections=("mechanics.forces.weight", "gravitation.universal.g_field", "gravitation.universal.newton_gravity"),
    params=WorldsParams,
    solve=solve_worlds,
    sliders=(
        Slider("mass", "mass of the block", "kg", 0.5, 100, 0.5),
        Slider("height", "drop height", "m", 0.5, 20, 0.5),
        Slider("length", "pendulum length", "m", 0.2, 5, 0.1),
        Slider("jump", "jump height on Earth", "m", 0.1, 1.5, 0.05),
    ),
    choices={
        "experiment": (("weight", "Weigh a block"), ("fall", "Drop a ball"), ("pendulum", "Swing a pendulum"), ("jump", "Jump")),
        "w1": _W,
        "w2": _W,
        "w3": _W,
        "w4": _W,
    },
    choice_labels={"experiment": "Experiment", "w1": "First world", "w2": "Second world", "w3": "Third world", "w4": "Fourth world"},
    presets=(
        ("Weigh it: Earth, Moon, Mars, Jupiter", {"experiment": "weight"}),
        ("Drop it: the rocky worlds", {"experiment": "fall", "w1": "mercury", "w2": "venus", "w3": "earth", "w4": "mars"}),
        ("Pendulum clocks on the giants", {"experiment": "pendulum", "w1": "jupiter", "w2": "saturn", "w3": "uranus", "w4": "neptune"}),
        ("Jump on the small worlds", {"experiment": "jump", "w1": "earth", "w2": "mars", "w3": "moon", "w4": "pluto"}),
    ),
)
