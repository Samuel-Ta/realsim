"""Standing waves on a string: two travelling waves and their sum.

A string of length L fixed at both ends, tension T and mass per length μ, vibrating in harmonic n:
wave speed v = √(T/μ), frequency fₙ = n·v/(2L), λₙ = 2L/n. The standing wave
y = 2A·sin(knx)·cos(ωt) is drawn as the sum of the two travelling waves A·sin(kx − ωt) and
A·sin(kx + ωt); the check is that the sum equals the standing-wave formula at every frame, and that
the nodes sit at x = mL/n.
"""

import math

import numpy as np
from pydantic import BaseModel, Field

from .base import Engine, Slider
from .figure import Animation, Axes, Circle, Figure, FigureCheck, Line, Readout


class WaveParams(BaseModel):
    harmonic: int = Field(3, ge=1, le=10)
    length: float = Field(1.0, gt=0.05, le=10)
    tension: float = Field(100.0, gt=0, le=1e4)
    linear_density: float = Field(0.01, gt=0, le=10)  # kg/m
    amplitude: float = Field(0.02, gt=0, le=0.5)  # of each travelling wave


def solve(p: WaveParams) -> Figure:
    L, n, A = p.length, p.harmonic, p.amplitude
    v = math.sqrt(p.tension / p.linear_density)
    lam = 2 * L / n
    f = v / lam
    k, w = 2 * math.pi / lam, 2 * math.pi * f
    xs = np.linspace(0, L, 241)
    period = 1 / f
    frames, tt = [], []
    worst = 0.0
    for t in np.linspace(0, period, 48, endpoint=False):
        right = A * np.sin(k * xs - w * t)
        left = A * np.sin(k * xs + w * t)
        total = right + left
        standing = 2 * A * np.sin(k * xs) * np.cos(w * t)
        worst = max(worst, float(np.max(np.abs(total - standing))))
        frames.append({
            "sum": [(float(x), float(y)) for x, y in zip(xs, total)],
            "right": [(float(x), float(y)) for x, y in zip(xs, right)],
            "left": [(float(x), float(y)) for x, y in zip(xs, left)],
        })
        tt.append(float(t))
    nodes = [m * L / n for m in range(n + 1)]
    node_err = max(abs(2 * A * math.sin(k * x)) for x in nodes)
    checks = [
        FigureCheck(name="the two travelling waves add up to 2A·sin(kx)·cos(ωt)", ok=worst < 1e-12 * max(A, 1e-12) * 10, value=worst / A, tolerance=1e-11),
        FigureCheck(name="nodes at x = mL/n", ok=node_err < 1e-12, value=node_err, tolerance=1e-12),
        FigureCheck(name="the string's ends don't move", ok=all(abs(fr["sum"][0][1]) < 1e-12 and abs(fr["sum"][-1][1]) < 1e-12 for fr in frames), value=0.0, tolerance=1e-12),
    ]
    first = frames[0]
    layers = [
        Line(points=[(0.0, 0.0), (L, 0.0)], role="axis", style="dotted", width=1),
        Line(id="right", points=first["right"], role="wave", style="dashed", width=1, label="travelling right"),
        Line(id="left", points=first["left"], role="envelope", style="dashed", width=1, label="travelling left"),
        Line(id="sum", points=first["sum"], role="wire", width=2.5, label="the string"),
        Line(points=[(float(x), float(2 * A * math.sin(k * x))) for x in xs], role="guide", style="dotted", width=1),
        Line(points=[(float(x), float(-2 * A * math.sin(k * x))) for x in xs], role="guide", style="dotted", width=1),
    ]
    for x in nodes:
        layers.append(Circle(center=(x, 0.0), r=4, px=True, role="guide", label="N"))
    return Figure(
        engine="waves",
        title=f"Standing wave: harmonic {n}",
        caption=f"{n + 1} nodes, {n} antinode{'s' if n > 1 else ''}. Dashed: the two travelling waves; solid: their sum.",
        axes=Axes(x_label="position along the string", y_label="displacement", bounds=((-0.05 * L, -3.2 * A), (1.05 * L, 3.2 * A)), equal=False, grid=True),
        layers=layers,
        animation=Animation(t=tt, frames=frames, loop=True),
        readouts=[
            Readout(id="harmonic", label="harmonic n", value=n, unit="", source="input"),
            Readout(id="wave_speed", label="wave speed v = √(T/μ)", value=v, unit="m/s", source="result"),
            Readout(id="wavelength", label="wavelength λ = 2L/n", value=lam, unit="m", source="result"),
            Readout(id="frequency", label="frequency f = v/λ", value=f, unit="Hz", source="result"),
        ],
        checks=checks,
        notes=["Ideal string fixed at both ends; small amplitude.", "The animation runs at one period per cycle (slowed down)."],
    )


ENGINE = Engine(
    name="waves",
    title="Standing waves",
    description="A vibrating string: two travelling waves add up to a standing wave.",
    sections=("waves.superposition.standing_waves", "waves.wave_basics.wave_properties", "sound.sound_waves.pipes_strings", "waves.wave_basics.wave_equation"),
    params=WaveParams,
    solve=solve,
    sliders=(
        Slider("harmonic", "harmonic n", "", 1, 8, 1),
        Slider("length", "length L", "m", 0.2, 3, 0.05),
        Slider("tension", "tension T", "N", 1, 500, 1),
        Slider("linear_density", "mass per length μ", "kg/m", 0.001, 0.1, 0.001),
    ),
)
