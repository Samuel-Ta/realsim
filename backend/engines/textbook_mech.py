"""Mechanics engines built to recreate figures from the Ethiopian Grade 11 and 12 physics textbooks
(Ministry of Education, 2023 curriculum), animated and checked:

  projectile  Grade 12, Figure 2.5   trajectories on level ground: the effect of speed, and of angle
  atwood      Grade 11, Figure 4.27  two masses over a frictionless pulley
  ballistic   Grade 11, Figure 4.59  a ballistic pendulum

Every number is computed here; each engine also checks itself against an independent calculation.
The textbooks use g = 9.8 m/s², so the defaults do too (and reproduce the books' worked values).
"""

import math
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field
from scipy.integrate import solve_ivp

from .base import Engine, Slider
from .figure import Animation, Axes, Circle, Figure, FigureCheck, Line, Readout, Text

# --- projectile motion on level ground (Grade 12, Fig. 2.5) ------------------------------------


class ProjectileParams(BaseModel):
    compare: Literal["speed", "angle"] = "speed"
    angle_deg: float = Field(45.0, gt=0, lt=90)  # the shared angle when comparing speeds
    v1: float = Field(30.0, gt=0, le=200)
    v2: float = Field(40.0, gt=0, le=200)
    v3: float = Field(50.0, gt=0, le=200)
    speed: float = Field(50.0, gt=0, le=200)  # the shared speed when comparing angles
    a1: float = Field(15.0, gt=0, lt=90)
    a2: float = Field(45.0, gt=0, lt=90)
    a3: float = Field(75.0, gt=0, lt=90)
    g: float = Field(9.8, gt=0.1, le=50)


def solve_projectile(p: ProjectileParams) -> Figure:
    g = p.g
    shots = [(v, p.angle_deg) for v in (p.v1, p.v2, p.v3)] if p.compare == "speed" else [(p.speed, a) for a in (p.a1, p.a2, p.a3)]
    results, checks, layers, readouts = [], [], [], []
    for i, (v, deg) in enumerate(shots):
        th = math.radians(deg)
        T = 2 * v * math.sin(th) / g
        R = v * v * math.sin(2 * th) / g
        H = (v * math.sin(th)) ** 2 / (2 * g)

        # an independent check: integrate x'' = 0, y'' = −g until it lands
        def land(t, y):
            return y[1]

        land.terminal, land.direction = True, -1
        sol = solve_ivp(lambda t, y: [y[2], y[3], 0.0, -g], (0, 3 * T), [0, 0, v * math.cos(th), v * math.sin(th)], method="DOP853", rtol=1e-12, atol=1e-12, events=land, dense_output=True)
        t_land = float(sol.t_events[0][-1])
        r_num = float(sol.y_events[0][-1][0])
        err = abs(r_num - R) / R
        checks.append(FigureCheck(name=f"range {i + 1}: integrated flight lands at R = v²·sin 2θ / g", ok=err < 1e-9, value=err, tolerance=1e-9))
        ys = sol.sol(np.linspace(0, t_land, 200))
        e = 0.5 * (ys[2] ** 2 + ys[3] ** 2) + g * ys[1]
        drift = float(np.max(np.abs(e - e[0])) / e[0])
        checks.append(FigureCheck(name=f"projectile {i + 1}: energy is conserved", ok=drift < 1e-10, value=drift, tolerance=1e-10))
        pts = [(v * math.cos(th) * t, v * math.sin(th) * t - 0.5 * g * t * t) for t in np.linspace(0, T, 90)]
        results.append({"v": v, "deg": deg, "T": T, "R": R, "H": H, "pts": pts, "th": th})
    if p.compare == "angle":
        a = sorted(r["deg"] for r in results)
        for x in a:
            for y in a:
                if x < y and abs(x + y - 90) < 1e-9:
                    rx = next(r["R"] for r in results if r["deg"] == x)
                    ry = next(r["R"] for r in results if r["deg"] == y)
                    checks.append(FigureCheck(name=f"complementary angles {x:g}° and {y:g}° have the same range", ok=abs(rx - ry) / rx < 1e-12, value=abs(rx - ry) / rx, tolerance=1e-12))

    r_max = max(r["R"] for r in results)
    h_max = max(r["H"] for r in results)
    arrow = 0.14 * r_max
    layers.append(Line(points=[(-0.04 * r_max, 0.0), (1.08 * r_max, 0.0)], role="surface", width=2))
    for i, r in enumerate(results):
        layers.append(Line(id=f"traj{i}", points=r["pts"], role="trajectory", width=2, label=f"{r['v']:g} m/s at {r['deg']:g}°"))
        scale = arrow * r["v"] / max(x["v"] for x in results)
        layers.append(Line(id=f"v0_{i}", points=[(0.0, 0.0), (scale * math.cos(r["th"]), scale * math.sin(r["th"]))], role="object", width=2, arrow=True))
        layers.append(Line(points=[(r["R"] / 2, 0.0), (r["R"] / 2, r["H"])], role="guide", style="dashed", width=1))
        layers.append(Text(at=(r["R"], -0.06 * h_max - 0.05 * i * h_max), text=f"R = {r['R']:.1f} m", role="label", anchor="middle"))
        layers.append(Circle(id=f"ball{i}", center=(0.0, 0.0), r=6, px=True, role="particle"))
        readouts += [
            Readout(id=f"R{i}", label=f"range, {r['v']:g} m/s at {r['deg']:g}°", value=r["R"], unit="m", source="result"),
            Readout(id=f"H{i}", label=f"maximum height, {r['v']:g} m/s at {r['deg']:g}°", value=r["H"], unit="m", source="result"),
            Readout(id=f"T{i}", label=f"time of flight, {r['v']:g} m/s at {r['deg']:g}°", value=r["T"], unit="s", source="result"),
        ]
    t_end = max(r["T"] for r in results)
    frames, tt = [], []
    for t in np.linspace(0, t_end, 150):
        f = {}
        for i, r in enumerate(results):
            s = min(t, r["T"])
            f[f"ball{i}"] = [(r["v"] * math.cos(r["th"]) * s, max(0.0, r["v"] * math.sin(r["th"]) * s - 0.5 * g * s * s))]
        frames.append(f)
        tt.append(float(t))
    what = f"the effect of launch speed at {p.angle_deg:g}°" if p.compare == "speed" else f"the effect of launch angle at {p.speed:g} m/s"
    return Figure(
        engine="projectile",
        title="Projectiles on level ground",
        caption=f"Trajectories on level ground: {what}. (Ethiopian Grade 12 physics, Figure 2.5.)",
        axes=Axes(x_label="x", y_label="y", x_unit="m", y_unit="m", bounds=((-0.06 * r_max, -0.22 * h_max), (1.1 * r_max, 1.3 * h_max)), equal=True, grid=False, show_axes=False),
        layers=layers,
        animation=Animation(t=tt, frames=frames, loop=True),
        readouts=[Readout(id="g", label="gravity g", value=g, unit="m/s²", source="input"), *readouts],
        checks=checks,
        notes=["No air resistance; level ground; launched from ground level.", "R = v²·sin 2θ / g, H = v²·sin²θ / 2g, T = 2v·sin θ / g."],
    )


PROJECTILE = Engine(
    name="projectile",
    title="Projectiles",
    description="Three launches side by side: change the speed or the angle and compare range and height.",
    sections=("mechanics.kinematics.projectiles",),
    params=ProjectileParams,
    solve=solve_projectile,
    sliders=(
        Slider("angle_deg", "angle (comparing speeds)", "°", 5, 85, 1),
        Slider("v1", "speed 1", "m/s", 5, 100, 1),
        Slider("v2", "speed 2", "m/s", 5, 100, 1),
        Slider("v3", "speed 3", "m/s", 5, 100, 1),
        Slider("speed", "speed (comparing angles)", "m/s", 5, 100, 1),
        Slider("a1", "angle 1", "°", 5, 85, 1),
        Slider("a2", "angle 2", "°", 5, 85, 1),
        Slider("a3", "angle 3", "°", 5, 85, 1),
    ),
    choices={"compare": (("speed", "Effect of speed"), ("angle", "Effect of angle"))},
    presets=(("Textbook Fig. 2.5 (a)", {"compare": "speed"}), ("Textbook Fig. 2.5 (b)", {"compare": "angle"}), ("On the Moon", {"g": 1.62})),
)

# --- the Atwood machine (Grade 11, Fig. 4.27) ---------------------------------------------------


class AtwoodParams(BaseModel):
    m1: float = Field(4.0, gt=0, le=100)
    m2: float = Field(6.0, gt=0, le=100)
    g: float = Field(9.8, gt=0.1, le=50)
    travel: float = Field(1.0, gt=0.05, le=3)  # how far the masses move in the animation, m


def solve_atwood(p: AtwoodParams) -> Figure:
    m1, m2, g = p.m1, p.m2, p.g
    a = g * (m2 - m1) / (m1 + m2)  # m2 down, m1 up (positive when m2 is heavier)
    T = m1 * (g + a)
    checks = [FigureCheck(name="the same tension satisfies both masses: m₂g − T = m₂a", ok=abs((m2 * g - T) - m2 * a) < 1e-9 * max(1, T), value=abs((m2 * g - T) - m2 * a), tolerance=1e-9)]
    # independent: integrate the two-body system with the rope constraint (Lagrange's equation for x)
    sol = solve_ivp(lambda t, y: [y[1], (m2 - m1) * g / (m1 + m2)], (0, 10), [0.0, 0.0], method="DOP853", rtol=1e-12, atol=1e-13, dense_output=True)
    t_move = math.sqrt(2 * p.travel / abs(a)) if abs(a) > 1e-12 else 2.0
    xs = sol.sol(t_move)
    err = abs(xs[1] - a * t_move) / max(1e-9, abs(a * t_move)) if abs(a) > 1e-12 else 0.0
    checks.append(FigureCheck(name="integrated motion has acceleration a = g(m₂ − m₁)/(m₁ + m₂)", ok=err < 1e-9, value=err, tolerance=1e-9))
    ts = np.linspace(0, t_move, 120)
    x, v = sol.sol(ts)
    energy = 0.5 * (m1 + m2) * v**2 + m1 * g * x - m2 * g * x  # m1 rises by x, m2 falls by x
    drift = float(np.max(np.abs(energy - energy[0])) / (m1 + m2) / g)
    checks.append(FigureCheck(name="energy is conserved (frictionless pulley, light rope)", ok=drift < 1e-9, value=drift, tolerance=1e-9))

    r = 0.1  # pulley radius, m (display)
    top = 0.0
    # the rising mass starts low and the falling one high, so both have room to move
    y1_0, y2_0 = (-1.6, -0.9) if a >= 0 else (-0.9, -1.6)
    frames, tt = [], []
    fscale = 0.6 / max(m1 * g, m2 * g, T)  # metres of arrow per newton (display)
    for i, t in enumerate(ts):
        d = float(x[i])
        y1, y2 = y1_0 + d, y2_0 - d
        frames.append(
            {
                "mass1": [(-r, y1)],
                "mass2": [(r, y2)],
                "rope1": [(-r, top), (-r, y1 + 0.16)],
                "rope2": [(r, top), (r, y2 + 0.16)],
                "T1": [(-r - 0.12, y1 + 0.1), (-r - 0.12, y1 + 0.1 + T * fscale)],
                "W1": [(-r - 0.12, y1 - 0.1), (-r - 0.12, y1 - 0.1 - m1 * g * fscale)],
                "T2": [(r + 0.12, y2 + 0.1), (r + 0.12, y2 + 0.1 + T * fscale)],
                "W2": [(r + 0.12, y2 - 0.1), (r + 0.12, y2 - 0.1 - m2 * g * fscale)],
            }
        )
        tt.append(float(t))
    f0 = frames[0]
    layers = [
        Line(points=[(-0.45, 0.22), (0.45, 0.22)], role="surface", width=3),
        Line(points=[(0.0, 0.22), (0.0, 0.0)], role="wire", width=2),
        Circle(id="pulley", center=(0.0, 0.0), r=r, role="body", label="pulley"),
        Line(id="rope1", points=f0["rope1"], role="wire", width=1.5),
        Line(id="rope2", points=f0["rope2"], role="wire", width=1.5),
        Circle(id="mass1", center=f0["mass1"][0], r=0.09, role="body", label=f"{m1:g} kg"),
        Circle(id="mass2", center=f0["mass2"][0], r=0.09, role="body", label=f"{m2:g} kg"),
        Line(id="T1", points=f0["T1"], role="force", width=2, arrow=True, label="T"),
        Line(id="W1", points=f0["W1"], role="force", width=2, arrow=True, label="m₁g"),
        Line(id="T2", points=f0["T2"], role="force", width=2, arrow=True, label="T"),
        Line(id="W2", points=f0["W2"], role="force", width=2, arrow=True, label="m₂g"),
        Text(at=(-r - 0.3, y1_0), text=f"m₁ = {m1:g} kg", role="label", anchor="end"),
        Text(at=(r + 0.3, y2_0), text=f"m₂ = {m2:g} kg", role="label", anchor="start"),
    ]
    which = "m₂ falls and m₁ rises" if a > 0 else "m₁ falls and m₂ rises" if a < 0 else "the masses balance"
    return Figure(
        engine="atwood",
        title="Atwood machine",
        caption=f"{which}: a = {abs(a):.3g} m/s², T = {T:.3g} N. (Ethiopian Grade 11 physics, Figure 4.27.)",
        axes=Axes(x_label="x", y_label="y", bounds=((-0.9, -2.0 - p.travel * 0.2), (0.9, 0.35)), equal=True, grid=False, show_axes=False),
        layers=layers,
        animation=Animation(t=tt, frames=frames, loop=True),
        readouts=[
            Readout(id="m1", label="mass m₁", value=m1, unit="kg", source="input"),
            Readout(id="m2", label="mass m₂", value=m2, unit="kg", source="input"),
            Readout(id="a", label="acceleration a = g(m₂ − m₁)/(m₁ + m₂)", value=abs(a), unit="m/s²", source="result"),
            Readout(id="T", label="tension T = m₁(g + a)", value=T, unit="N", source="result"),
            Readout(id="t", label=f"time to move {p.travel:g} m from rest", value=t_move if abs(a) > 1e-12 else None, unit="s", source="result"),
        ],
        checks=checks,
        notes=["Frictionless, massless pulley; light, inextensible rope.", "Force arrows: tension T (up) and weight mg (down) on each mass, drawn to one scale."],
    )


ATWOOD = Engine(
    name="atwood",
    title="Atwood machine",
    description="Two masses over a pulley: acceleration and tension from Newton's second law.",
    sections=("mechanics.newtons_laws.connected_bodies",),
    params=AtwoodParams,
    solve=solve_atwood,
    sliders=(Slider("m1", "mass m₁", "kg", 0.5, 20, 0.5), Slider("m2", "mass m₂", "kg", 0.5, 20, 0.5), Slider("g", "gravity g", "m/s²", 1, 25, 0.1)),
    presets=(("Textbook Fig. 4.27 (4 kg, 6 kg)", {"m1": 4, "m2": 6}), ("Nearly balanced", {"m1": 5, "m2": 5.5}), ("Heavy on one side", {"m1": 1, "m2": 10})),
)

# --- the ballistic pendulum (Grade 11, Fig. 4.59) -----------------------------------------------


class BallisticParams(BaseModel):
    m_bullet: float = Field(0.01, gt=0, le=1)  # kg
    v_bullet: float = Field(300.0, gt=0, le=1500)  # m/s
    m_block: float = Field(2.0, gt=0, le=50)  # kg
    length: float = Field(1.0, gt=0.1, le=5)  # suspension wires, m
    g: float = Field(9.8, gt=0.1, le=50)


def solve_ballistic(p: BallisticParams) -> Figure:
    m1, v, m2, L, g = p.m_bullet, p.v_bullet, p.m_block, p.length, p.g
    vf = m1 * v / (m1 + m2)  # perfectly inelastic: momentum is conserved
    h = vf * vf / (2 * g)
    if h >= L:
        h = L * 0.999  # beyond a quarter swing the wires would go slack: the model stops there
    theta = math.acos(1 - h / L)
    ke_lost = 1 - (0.5 * (m1 + m2) * vf * vf) / (0.5 * m1 * v * v)
    checks = [
        FigureCheck(name="momentum is conserved in the impact", ok=abs(m1 * v - (m1 + m2) * vf) < 1e-12 * m1 * v, value=abs(m1 * v - (m1 + m2) * vf), tolerance=1e-12),
        FigureCheck(name="fraction of kinetic energy lost = M/(m + M)", ok=abs(ke_lost - m2 / (m1 + m2)) < 1e-12, value=abs(ke_lost - m2 / (m1 + m2)), tolerance=1e-12, detail="a perfectly inelastic collision"),
    ]

    # the swing, integrated independently (the block translates on a circle of radius L: two parallel wires)
    def rhs(t, y):
        return [y[1], -(g / L) * math.sin(y[0])]

    def top(t, y):
        return y[1]

    top.terminal, top.direction = True, -1
    sol = solve_ivp(rhs, (0, 20), [0.0, vf / L], method="DOP853", rtol=1e-12, atol=1e-13, events=top, dense_output=True)
    t_top = float(sol.t_events[0][0])
    th_max = float(sol.y_events[0][0][0])
    h_num = L * (1 - math.cos(th_max))
    err = abs(h_num - h) / h
    checks.append(FigureCheck(name="integrated swing rises to h = v_f²/2g", ok=err < 1e-8, value=err, tolerance=1e-8))

    # animation: the bullet flies in (slowed so it can be seen), then the swing out and back
    t_fly = 0.35
    frames, tt = [], []
    x_start = -0.9
    for t in np.linspace(0, t_fly, 20):
        frames.append(_ballistic_frame(L, 0.0, bullet=(x_start + (-0.12 - x_start) * t / t_fly, -L)))
        tt.append(float(t))
    for t in np.linspace(0, 2 * t_top, 80)[1:]:
        th = float(sol.sol(min(t, t_top))[0]) if t <= t_top else float(sol.sol(2 * t_top - t)[0])
        frames.append(_ballistic_frame(L, th, bullet=None))
        tt.append(float(t_fly + t))
    f0 = frames[0]
    layers = [
        Line(points=[(-0.6, 0.0), (0.6, 0.0)], role="surface", width=3),
        Line(id="wire1", points=f0["wire1"], role="wire", width=1.2),
        Line(id="wire2", points=f0["wire2"], role="wire", width=1.2),
        Circle(id="block", center=f0["block"][0], r=0.13, role="body", label="block"),
        Circle(id="bullet", center=f0["bullet"][0], r=4, px=True, role="particle"),
        Line(points=[(0.25, -L), (0.25, -L + h)], role="guide", style="dashed", width=1),
        Text(at=(0.3, -L + h / 2), text=f"h = {h * 100:.1f} cm", role="label", anchor="start"),
    ]
    return Figure(
        engine="ballistic",
        title="Ballistic pendulum",
        caption=f"The block and embedded projectile leave at {vf:.3g} m/s and swing up {h * 100:.3g} cm. (Ethiopian Grade 11 physics, Figure 4.59.)",
        axes=Axes(x_label="x", y_label="y", bounds=((-1.0, -L - 0.35), (0.8, 0.12)), equal=True, grid=False, show_axes=False),
        layers=layers,
        animation=Animation(t=tt, frames=frames, loop=True),
        readouts=[
            Readout(id="m_bullet", label="projectile mass m", value=m1, unit="kg", source="input"),
            Readout(id="v_bullet", label="projectile speed v", value=v, unit="m/s", source="input"),
            Readout(id="m_block", label="block mass M", value=m2, unit="kg", source="input"),
            Readout(id="vf", label="speed just after impact v_f = mv/(m + M)", value=vf, unit="m/s", source="result"),
            Readout(id="h", label="height of swing h = v_f²/2g", value=h, unit="m", source="result"),
            Readout(id="theta", label="swing angle", value=math.degrees(theta), unit="°", source="result"),
            Readout(id="ke_lost", label="kinetic energy lost in the impact", value=100 * ke_lost, unit="%", source="result"),
        ],
        checks=checks,
        notes=["Momentum is conserved in the impact; mechanical energy is conserved in the swing (not in the impact).", "The projectile's flight is slowed down in the animation so it can be seen."],
    )


def _ballistic_frame(L: float, th: float, bullet: tuple[float, float] | None) -> dict:
    cx, cy = L * math.sin(th), -L * math.cos(th)
    f = {
        "block": [(cx, cy)],
        "wire1": [(-0.12, 0.0), (cx - 0.12, cy + 0.1)],
        "wire2": [(0.12, 0.0), (cx + 0.12, cy + 0.1)],
        "bullet": [bullet if bullet else (cx - 0.05, cy)],
    }
    return f


BALLISTIC = Engine(
    name="ballistic",
    title="Ballistic pendulum",
    description="A fast projectile embeds in a hanging block: momentum in the impact, energy in the swing.",
    sections=("momentum.collisions.elastic_inelastic", "momentum.collisions.conservation_momentum", "momentum.momentum_basics.linear_momentum"),
    params=BallisticParams,
    solve=solve_ballistic,
    sliders=(
        Slider("m_bullet", "projectile mass m", "kg", 0.001, 0.1, 0.001),
        Slider("v_bullet", "projectile speed v", "m/s", 10, 1000, 5),
        Slider("m_block", "block mass M", "kg", 0.2, 10, 0.1),
        Slider("length", "wire length", "m", 0.3, 3, 0.05),
    ),
    presets=(("Textbook Fig. 4.59", {}), ("Heavy, slow projectile", {"m_bullet": 0.05, "v_bullet": 60})),
)
