"""The pendulum: the full equation θ'' = −(g/L)·sin θ − γθ', against the small-angle approximation.

Integrated with SciPy (DOP853, tight tolerances). Without damping the measured period must equal
the exact period 4·√(L/g)·K(sin²(θ₀/2)) (complete elliptic integral) and energy must be conserved;
the small-angle period 2π√(L/g) is shown beside it, so the student sees where the approximation
breaks down.
"""

import math

import numpy as np
from pydantic import BaseModel, Field
from scipy.integrate import solve_ivp
from scipy.special import ellipk

from .base import Engine, Slider
from .figure import Animation, Axes, Circle, Figure, FigureCheck, Line, Readout


class PendulumParams(BaseModel):
    length: float = Field(1.0, gt=0.05, le=20)
    amplitude_deg: float = Field(30.0, gt=0.5, lt=179)
    g: float = Field(9.81, gt=0.1, le=50)
    damping: float = Field(0.0, ge=0, le=5)  # γ, 1/s


def solve(p: PendulumParams) -> Figure:
    L, g, gam = p.length, p.g, p.damping
    th0 = math.radians(p.amplitude_deg)
    t_small = 2 * math.pi * math.sqrt(L / g)
    t_exact = 4 * math.sqrt(L / g) * ellipk(math.sin(th0 / 2) ** 2)
    t_end = 3 * t_exact

    def rhs(t, y):
        return [y[1], -(g / L) * math.sin(y[0]) - gam * y[1]]

    def turn(t, y):  # θ' = 0 going from + to −: a turning point on the right
        return y[1]

    turn.direction = -1
    sol = solve_ivp(rhs, (0, t_end), [th0, 0.0], method="DOP853", rtol=1e-11, atol=1e-13, dense_output=True, events=turn)
    turns = [t for t in sol.t_events[0] if t > 1e-6]
    measured = float(np.mean(np.diff([0.0, *turns]))) if turns else None

    # energy per unit mass: ½L²θ'² + gL(1 − cos θ)
    ts = np.linspace(0, t_end, 600)
    ys = sol.sol(ts)
    energy = 0.5 * L**2 * ys[1] ** 2 + g * L * (1 - np.cos(ys[0]))
    checks = []
    if gam == 0:
        drift = float(np.max(np.abs(energy - energy[0])) / energy[0])
        checks.append(FigureCheck(name="energy is conserved (no damping)", ok=drift < 1e-8, value=drift, tolerance=1e-8))
        if measured is not None:
            err = abs(measured - t_exact) / t_exact
            checks.append(FigureCheck(name="measured period = exact period 4√(L/g)·K(sin²(θ₀/2))", ok=err < 1e-8, value=err, tolerance=1e-8, detail="elliptic integral"))
    else:
        lost = float(1 - energy[-1] / energy[0])
        checks.append(FigureCheck(name="damping only removes energy", ok=bool(np.all(np.diff(energy) <= 1e-9 * energy[0])), value=lost, tolerance=0.0, detail="energy never increases"))

    # animation: the bob and the string over two periods
    frames, tt = [], []
    for t in np.linspace(0, 2 * t_exact, 120):
        th = float(sol.sol(t)[0])
        bob = (L * math.sin(th), -L * math.cos(th))
        frames.append({"string": [(0.0, 0.0), bob], "bob": [bob]})
        tt.append(float(t))
    bob0 = (L * math.sin(th0), -L * math.cos(th0))
    arc = [(L * math.sin(a), -L * math.cos(a)) for a in np.linspace(-th0, th0, 60)]
    layers = [
        Line(points=[(-0.3 * L, 0.0), (0.3 * L, 0.0)], role="surface", width=3),
        Line(points=arc, role="trajectory", style="dotted", width=1),
        Line(points=[(0.0, 0.0), (0.0, -L * 1.05)], role="guide", style="dashed", width=1),
        Line(id="string", points=[(0.0, 0.0), bob0], role="wire", width=1.5),
        Circle(id="bob", center=bob0, r=0.05 * L, role="body"),
    ]
    graph_t = np.linspace(0, 2 * t_exact, 300)
    full = [(float(t), math.degrees(float(sol.sol(t)[0]))) for t in graph_t]
    small = [(float(t), p.amplitude_deg * math.exp(-gam * t / 2) * math.cos(math.sqrt(g / L) * t)) for t in graph_t]
    pct = 100 * (t_exact - t_small) / t_small
    return Figure(
        engine="pendulum",
        title="Simple pendulum",
        caption=f"At {p.amplitude_deg:g}°, the true period is {pct:.2f}% longer than the small-angle formula gives." if gam == 0 else "With damping, the swings die away.",
        axes=Axes(x_label="x", y_label="y", bounds=((-1.15 * L, -1.2 * L), (1.15 * L, 0.15 * L)), equal=True, grid=False, show_axes=False),
        layers=layers,
        animation=Animation(t=tt, frames=frames, loop=True),
        readouts=[
            Readout(id="length", label="length L", value=L, unit="m", source="input"),
            Readout(id="amplitude", label="amplitude θ₀", value=p.amplitude_deg, unit="°", source="input"),
            Readout(id="period_exact", label="true period (elliptic integral)", value=t_exact, unit="s", source="result"),
            Readout(id="period_small", label="small-angle period 2π√(L/g)", value=t_small, unit="s", source="result", note="an approximation"),
            Readout(id="period_measured", label="period measured from the simulation", value=measured, unit="s", source="result"),
        ],
        checks=checks,
        notes=["Point mass on a light, rigid rod; no air resistance unless damping is set.", "The graph compares the full motion with the small-angle approximation."],
        graphs=[{"title": "Angle against time", "x_label": "time (s)", "y_label": "angle (°)", "series": [{"label": "full equation", "points": full, "style": "solid"}, {"label": "small-angle approximation", "points": small, "style": "dashed"}]}],
    )


ENGINE = Engine(
    name="pendulum",
    title="Pendulum",
    description="A pendulum at any amplitude, against the small-angle formula.",
    sections=("oscillations.shm.pendulum", "oscillations.shm.shm_basics", "oscillations.damping.damped", "oscillations.shm.shm_energy"),
    params=PendulumParams,
    solve=solve,
    sliders=(
        Slider("length", "length L", "m", 0.1, 5, 0.05),
        Slider("amplitude_deg", "amplitude θ₀", "°", 1, 170, 1),
        Slider("g", "gravity g", "m/s²", 1, 25, 0.01),
        Slider("damping", "damping γ", "1/s", 0, 1, 0.01),
    ),
    presets=(("Small swing", {"amplitude_deg": 10}), ("Big swing", {"amplitude_deg": 120}), ("On the Moon", {"g": 1.62})),
)
