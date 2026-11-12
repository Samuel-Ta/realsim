"""A gas of hard disks in a box: kinetic theory, measured.

Event-driven molecular dynamics in 2D (reduced units: particle mass m = 1, k_B = 1, box side 1).
Every collision (disk–disk, disk–wall) is found exactly and is perfectly elastic, so there is no
time-step error and kinetic energy is conserved to rounding. Pressure is measured as the impulse on
the walls per unit time per unit length of wall, with a statistical uncertainty from block averages.
It is compared with the 2D ideal gas law P·A = N·k·T and with its first correction for the disks'
own size, P·A/(N·k·T) = 1 + B₂·N/A with B₂ = πσ²/2 (σ = disk diameter). A is the area the disks'
centres can reach, (L − 2r)², and the wall length that takes the hits is L − 2r per side.
"""

import heapq
import math

import numpy as np
from pydantic import BaseModel, Field

from .base import Engine, Slider
from .figure import Animation, Axes, Circle, Figure, FigureCheck, Line, Readout


class GasParams(BaseModel):
    particles: int = Field(40, ge=5, le=80)
    temperature: float = Field(1.0, gt=0.05, le=20)  # k·T in reduced energy units
    radius: float = Field(0.02, gt=0.002, le=0.04)
    seed: int = Field(1, ge=0, le=10_000)


def simulate(n: int, kT: float, r: float, seed: int, n_frames: int = 160):
    rng = np.random.default_rng(seed)
    L, sigma = 1.0, 2 * r
    pos = []
    while len(pos) < n:  # random, non-overlapping
        cand = rng.uniform(r, L - r, 2)
        if all(np.hypot(*(cand - q)) > sigma * 1.02 for q in pos):
            pos.append(cand)
    x = np.array(pos)
    v = rng.normal(0, math.sqrt(kT), (n, 2))
    v -= v.mean(axis=0)
    v *= math.sqrt(kT / (0.5 * np.mean(np.sum(v**2, axis=1))))  # exactly ⟨½mv²⟩ = kT in 2D
    ke0 = 0.5 * float(np.sum(v**2))
    v_rms = math.sqrt(2 * kT)
    t_total = 50 * L / v_rms
    counts = np.zeros(n, dtype=int)
    heap: list = []

    def wall_events(i, t):
        out = []
        for d in (0, 1):
            if v[i, d] > 0:
                out.append((t + (L - r - x[i, d]) / v[i, d], "w", i, d))
            elif v[i, d] < 0:
                out.append((t + (r - x[i, d]) / v[i, d], "w", i, d))
        return out

    def pair_events(i, t):
        dr = x - x[i]
        dv = v - v[i]
        b = np.sum(dr * dv, axis=1)
        dv2 = np.sum(dv * dv, axis=1)
        dr2 = np.sum(dr * dr, axis=1)
        disc = b * b - dv2 * (dr2 - sigma * sigma)
        out = []
        for j in np.where((b < 0) & (disc > 0) & (dv2 > 0))[0]:
            if j != i:
                out.append((t + float(-(b[j] + math.sqrt(disc[j])) / dv2[j]), "p", i, int(j)))
        return out

    def schedule(i, t):
        for ev in wall_events(i, t) + pair_events(i, t):
            tt, kind, a, b = ev
            heapq.heappush(heap, (tt, kind, a, b, counts[a], counts[b] if kind == "p" else -1))

    for i in range(n):
        schedule(i, 0.0)
    t = 0.0
    n_blocks = 10
    impulse_blocks = np.zeros(n_blocks)
    frame_times = list(np.linspace(0, t_total * 0.25, n_frames))
    frames, speeds = [], []
    while heap:
        tt, kind, a, b, ca, cb = heapq.heappop(heap)
        if tt > t_total:
            break
        if ca != counts[a] or (kind == "p" and cb != counts[b]):
            continue  # stale: one of the particles has collided since
        while frame_times and frame_times[0] <= tt:
            ft = frame_times.pop(0)
            fx = x + v * (ft - t)
            frames.append((ft, [(float(p[0]), float(p[1])) for p in fx]))
            speeds.extend(np.hypot(v[:, 0], v[:, 1]).tolist())
        x += v * (tt - t)
        t = tt
        if kind == "w":
            impulse_blocks[min(int(t / t_total * n_blocks), n_blocks - 1)] += 2 * abs(v[a, b])
            v[a, b] = -v[a, b]
            x[a, b] = min(max(x[a, b], r), L - r)
            counts[a] += 1
            schedule(a, t)
        else:
            dr = x[b] - x[a]
            dv = v[b] - v[a]
            jn = np.dot(dr, dv) / np.dot(dr, dr) * dr  # equal masses: exchange the normal components
            v[a] += jn
            v[b] -= jn
            counts[a] += 1
            counts[b] += 1
            schedule(a, t)
            schedule(b, t)
    ke1 = 0.5 * float(np.sum(v**2))
    # a disk's centre stays at least r from every wall: contacts happen along L − 2r of each side
    perimeter = 4 * (L - 2 * r)
    p_blocks = impulse_blocks / (t_total / n_blocks) / perimeter
    return {
        "frames": frames, "speeds": speeds, "p_mean": float(np.mean(p_blocks)), "p_err": float(np.std(p_blocks, ddof=1) / math.sqrt(n_blocks)),
        "ke0": ke0, "ke1": ke1, "t_total": t_total, "x": x,
    }


def solve(p: GasParams) -> Figure:
    n, kT, r = p.particles, p.temperature, p.radius
    run = simulate(n, kT, r, p.seed)
    A = (1.0 - 2 * r) ** 2  # the area the centres can reach
    p_ideal = n * kT / A
    b2 = math.pi * (2 * r) ** 2 / 2
    p_corr = p_ideal * (1 + b2 * n / A)
    tol = 3 * run["p_err"] + 0.03 * p_corr  # statistics, plus the neglected higher virial terms
    checks = [
        FigureCheck(name="kinetic energy is conserved (elastic collisions)", ok=abs(run["ke1"] - run["ke0"]) / run["ke0"] < 1e-9, value=abs(run["ke1"] - run["ke0"]) / run["ke0"], tolerance=1e-9),
        FigureCheck(
            name="measured pressure agrees with P·A = NkT(1 + B₂N/A)",
            ok=abs(run["p_mean"] - p_corr) <= tol,
            value=abs(run["p_mean"] - p_corr) / p_corr,
            tolerance=tol / p_corr,
            detail=f"within 3 standard errors (±{run['p_err']:.3g}) and 3% for higher virial terms",
        ),
    ]
    frames = run["frames"]
    first = frames[0][1]
    layers = [Line(points=[(0, 0), (1, 0), (1, 1), (0, 1), (0, 0)], role="surface", width=2)]
    for k, pt in enumerate(first):
        layers.append(Circle(id=f"m{k}", center=pt, r=r, role="particle"))
    anim = Animation(t=[f[0] for f in frames], frames=[{f"m{k}": [pt] for k, pt in enumerate(f[1])} for f in frames], loop=True, time_unit="")
    # speed distribution against 2D Maxwell–Boltzmann: f(v) = (v/kT)·exp(−v²/2kT)
    sp = np.array(run["speeds"])
    vmax = float(np.percentile(sp, 99.5)) * 1.1
    hist, edges = np.histogram(sp, bins=24, range=(0, vmax), density=True)
    centers = 0.5 * (edges[:-1] + edges[1:])
    theory = [(float(u), float(u / kT * math.exp(-u * u / (2 * kT)))) for u in np.linspace(0, vmax, 120)]
    measured = [(float(c), float(h)) for c, h in zip(centers, hist)]
    frac = n * math.pi * r * r / A
    return Figure(
        engine="gas",
        title="Gas molecules in a box",
        caption=f"{n} molecules colliding elastically. Measured pressure {run['p_mean']:.3g} ± {run['p_err']:.2g}; the ideal gas law gives {p_ideal:.3g}, with the molecules' own size {p_corr:.3g}.",
        axes=Axes(x_label="", y_label="", x_unit="", y_unit="", bounds=((-0.02, -0.02), (1.02, 1.02)), equal=True, grid=False, show_axes=False),
        layers=layers,
        animation=anim,
        readouts=[
            Readout(id="particles", label="molecules N", value=n, unit="", source="input"),
            Readout(id="temperature", label="temperature kT", value=kT, unit="(reduced)", source="input"),
            Readout(id="area_fraction", label="area taken by the molecules", value=100 * frac, unit="%", source="result"),
            Readout(id="pressure_measured", label="pressure measured on the walls", value=run["p_mean"], unit="(reduced)", source="result", note=f"± {run['p_err']:.2g} (standard error)"),
            Readout(id="pressure_ideal", label="ideal gas law NkT/A", value=p_ideal, unit="(reduced)", source="result"),
            Readout(id="pressure_corrected", label="with the molecules' size", value=p_corr, unit="(reduced)", source="result"),
        ],
        checks=checks,
        notes=["A 2D model gas in reduced units (m = k = box side = 1).", "Collisions are found exactly (event-driven), not with time steps.", "Pressure has a statistical uncertainty: it comes from a finite number of wall hits."],
        graphs=[{"title": "Speed distribution", "x_label": "speed", "y_label": "probability density", "series": [{"label": "measured", "points": measured, "style": "bars"}, {"label": "Maxwell–Boltzmann (2D)", "points": theory, "style": "solid"}]}],
    )


ENGINE = Engine(
    name="gas",
    title="Gas in a box",
    description="Molecules colliding in a box: pressure and speeds measured, against kinetic theory.",
    sections=("kinetic_theory.molecular.kinetic_model", "kinetic_theory.molecular.molecular_speeds", "kinetic_theory.gas_laws.ideal_gas"),
    params=GasParams,
    solve=solve,
    sliders=(
        Slider("particles", "molecules N", "", 5, 80, 1),
        Slider("temperature", "temperature kT", "", 0.2, 5, 0.1),
        Slider("radius", "molecule radius", "", 0.005, 0.035, 0.001),
    ),
)
