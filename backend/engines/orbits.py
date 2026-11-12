"""Orbits around a planet or star: Newton's law of gravitation, integrated.

The satellite starts at distance r₀ moving sideways at a chosen fraction of the circular-orbit speed.
Energy E = ½v² − GM/r and angular momentum h = r × v (per unit mass) must stay constant; for a bound
orbit the measured period must equal Kepler's 2π√(a³/GM) with a = −GM/(2E), and the orbit must sweep
equal areas in equal times (Kepler's second law).
"""

import math

import numpy as np
from pydantic import BaseModel, Field
from scipy.integrate import solve_ivp

from quantities.constants import CONSTANTS

from .base import Engine, Slider
from .figure import Animation, Axes, Circle, Figure, FigureCheck, Line, Readout, Text

G = CONSTANTS["G"].value


class OrbitParams(BaseModel):
    central_mass: float = Field(5.97e24, gt=1e10, le=1e32)
    start_radius_km: float = Field(10_000.0, gt=1, le=1e10)  # km, for a readable control; SI inside
    speed_fraction: float = Field(1.15, gt=0.05, le=1.6)  # of the circular-orbit speed at r₀


def solve(p: OrbitParams) -> Figure:
    mu = G * p.central_mass
    r0 = p.start_radius_km * 1e3
    v_circ = math.sqrt(mu / r0)
    v0 = p.speed_fraction * v_circ
    E = 0.5 * v0**2 - mu / r0
    h = r0 * v0
    bound = E < 0
    a = -mu / (2 * E) if bound else None
    ecc = math.sqrt(max(0.0, 1 + 2 * E * h**2 / mu**2))
    t_kepler = 2 * math.pi * math.sqrt(a**3 / mu) if bound else None
    t_end = 1.5 * t_kepler if bound else 6 * r0 / v0

    def rhs(t, y):
        x, yy, vx, vy = y
        r3 = (x * x + yy * yy) ** 1.5
        return [vx, vy, -mu * x / r3, -mu * yy / r3]

    def back_on_axis(t, y):  # crossing the +x axis going up: one revolution
        return y[1]

    back_on_axis.direction = 1
    sol = solve_ivp(rhs, (0, t_end), [r0, 0.0, 0.0, v0], method="DOP853", rtol=1e-11, atol=1e-6, dense_output=True, events=back_on_axis, max_step=t_end / 1500)  # small steps: the interpolated path that is drawn and checked is as accurate as the steps
    ts = np.linspace(0, t_end, 1500)
    Y = sol.sol(ts)
    energy = 0.5 * (Y[2] ** 2 + Y[3] ** 2) - mu / np.hypot(Y[0], Y[1])
    ang = Y[0] * Y[3] - Y[1] * Y[2]
    checks = [
        FigureCheck(name="energy is conserved", ok=float(np.max(np.abs(energy - E)) / abs(E)) < 1e-8, value=float(np.max(np.abs(energy - E)) / abs(E)), tolerance=1e-8),
        FigureCheck(name="angular momentum is conserved (Kepler's 2nd law: equal areas in equal times)", ok=float(np.max(np.abs(ang - h)) / h) < 1e-8, value=float(np.max(np.abs(ang - h)) / h), tolerance=1e-8),
    ]
    revs = [t for t in sol.t_events[0] if t > 1e-6 * t_end]
    measured = float(revs[0]) if revs else None
    if bound and measured is not None:
        err = abs(measured - t_kepler) / t_kepler
        checks.append(FigureCheck(name="measured period = Kepler's 2π√(a³/GM)", ok=err < 1e-8, value=err, tolerance=1e-8, detail="Kepler's third law"))

    one = sol.sol(np.linspace(0, min(t_end, t_kepler or t_end), 400))
    path = [(float(x), float(y)) for x, y in zip(one[0], one[1])]
    rmax = max(math.hypot(x, y) for x, y in path)
    frames, tt = [], []
    for t in np.linspace(0, t_kepler if bound else t_end, 120, endpoint=not bound):
        x, y = sol.sol(t)[:2]
        frames.append({"sat": [(float(x), float(y))]})
        tt.append(float(t))
    planet_r = min(r0 * 0.35, rmax * 0.12)
    layers = [
        Line(points=path, role="trajectory", style="dashed" if not bound else "solid", width=1.5),
        Circle(center=(0.0, 0.0), r=planet_r, role="body", label="M"),
        Circle(id="sat", center=(r0, 0.0), r=5, px=True, role="particle"),
        Text(at=(r0, -rmax * 0.07), text="start", role="label"),
    ]
    span = rmax * 1.15
    kind = "circular" if ecc < 1e-6 else ("elliptical" if bound else ("parabolic" if abs(ecc - 1) < 1e-9 else "hyperbolic: it escapes"))
    return Figure(
        engine="orbits",
        title="Orbit",
        caption=f"The orbit is {kind} (eccentricity {ecc:.3f}).",
        axes=Axes(x_label="x", y_label="y", bounds=((-span, -span), (span, span)), equal=True, grid=False),
        layers=layers,
        animation=Animation(t=tt, frames=frames, loop=bound),
        readouts=[
            Readout(id="central_mass", label="central mass M", value=p.central_mass, unit="kg", source="input"),
            Readout(id="start_radius", label="starting distance r₀", value=r0, unit="m", source="input"),
            Readout(id="start_speed", label="starting speed", value=v0, unit="m/s", source="result", note=f"{p.speed_fraction:g} × the circular speed {v_circ:.4g} m/s"),
            Readout(id="eccentricity", label="eccentricity e", value=ecc, unit="", source="result"),
            Readout(id="semi_major_axis", label="semi-major axis a", value=a, unit="m", source="result"),
            Readout(id="period_kepler", label="period from Kepler's third law", value=t_kepler, unit="s", source="result"),
            Readout(id="period_measured", label="period measured from the simulation", value=measured, unit="s", source="result"),
        ],
        checks=checks,
        notes=["The central body doesn't move (its mass is much larger); no other bodies; Newtonian gravity."],
    )


ENGINE = Engine(
    name="orbits",
    title="Orbits",
    description="A satellite's path under gravity: circles, ellipses and escape, checked with Kepler's laws.",
    sections=("gravitation.orbits.orbital_motion", "gravitation.orbits.kepler", "gravitation.orbits.escape"),
    params=OrbitParams,
    solve=solve,
    sliders=(
        Slider("speed_fraction", "start speed (× circular speed)", "", 0.3, 1.5, 0.01),
        Slider("start_radius_km", "start distance r₀", "km", 6600, 50000, 100),
    ),
    presets=(("Circular", {"speed_fraction": 1.0}), ("Elliptical", {"speed_fraction": 1.2}), ("Escape", {"speed_fraction": 1.45})),
)
