"""Electric fields of point charges: field lines and equipotentials in a plane.

Field lines are integrated (RK4 along E/|E|) from small circles around each positive charge, with the
number of lines proportional to the charge. Equipotentials are contours of V on a grid (marching
squares). Checks: Gauss's law (the flux of E through a circle around each charge is q/ε₀), and
E = −∇V at sample points (finite differences against Coulomb's law).
"""

import math
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field

from quantities.constants import CONSTANTS

from .base import Engine, Slider
from .figure import Axes, Circle, Figure, FigureCheck, Line, Readout, Text

K = CONSTANTS["k_e"].value
EPS0 = CONSTANTS["epsilon_0"].value
Preset = Literal["dipole", "like_charges", "single", "unequal"]


class FieldParams(BaseModel):
    arrangement: Preset = "dipole"
    q1_uc: float = Field(2.0, ge=-20, le=20)  # µC
    q2_uc: float = Field(-2.0, ge=-20, le=20)
    separation: float = Field(0.2, gt=0.01, le=2.0)  # m


def _charges(p: FieldParams) -> list[tuple[float, float, float]]:
    d = p.separation / 2
    if p.arrangement == "single":
        return [(0.0, 0.0, p.q1_uc * 1e-6)]
    if p.arrangement == "like_charges":
        return [(-d, 0.0, abs(p.q1_uc) * 1e-6), (d, 0.0, abs(p.q1_uc) * 1e-6)]
    if p.arrangement == "dipole":
        return [(-d, 0.0, abs(p.q1_uc) * 1e-6), (d, 0.0, -abs(p.q1_uc) * 1e-6)]
    return [(-d, 0.0, p.q1_uc * 1e-6), (d, 0.0, p.q2_uc * 1e-6)]


def field(charges, x, y):
    ex = ey = 0.0
    for cx, cy, q in charges:
        dx, dy = x - cx, y - cy
        r2 = dx * dx + dy * dy
        r3 = r2 * math.sqrt(r2)
        ex += K * q * dx / r3
        ey += K * q * dy / r3
    return ex, ey


def potential(charges, x, y):
    return sum(K * q / math.hypot(x - cx, y - cy) for cx, cy, q in charges)


def _line(charges, start, sign, bounds, step, r_stop):
    (xmin, ymin), (xmax, ymax) = bounds
    pts = [start]
    x, y = start

    def dirn(x, y):
        ex, ey = field(charges, x, y)
        n = math.hypot(ex, ey) or 1.0
        return sign * ex / n, sign * ey / n

    for _ in range(4000):
        k1 = dirn(x, y)
        k2 = dirn(x + 0.5 * step * k1[0], y + 0.5 * step * k1[1])
        k3 = dirn(x + 0.5 * step * k2[0], y + 0.5 * step * k2[1])
        k4 = dirn(x + step * k3[0], y + step * k3[1])
        x += step * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) / 6
        y += step * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) / 6
        pts.append((x, y))
        if not (xmin <= x <= xmax and ymin <= y <= ymax):
            break
        if any(math.hypot(x - cx, y - cy) < r_stop for cx, cy, q in charges if q * sign < 0):
            break
    return pts


def _contours(xs, ys, V, level):
    """Marching squares: line segments where V crosses `level`, joined into polylines."""
    segs = []
    for j in range(len(ys) - 1):
        for i in range(len(xs) - 1):
            c = [V[j, i], V[j, i + 1], V[j + 1, i + 1], V[j + 1, i]]
            if not all(np.isfinite(c)):
                continue
            corners = [(xs[i], ys[j]), (xs[i + 1], ys[j]), (xs[i + 1], ys[j + 1]), (xs[i], ys[j + 1])]
            pts = []
            for a in range(4):
                b = (a + 1) % 4
                va, vb = c[a], c[b]
                if (va - level) * (vb - level) < 0:
                    s = (level - va) / (vb - va)
                    pts.append((corners[a][0] + s * (corners[b][0] - corners[a][0]), corners[a][1] + s * (corners[b][1] - corners[a][1])))
            if len(pts) == 2:
                segs.append(pts)
            elif len(pts) == 4:
                segs.append(pts[:2])
                segs.append(pts[2:])
    # join segments that share endpoints
    lines = []
    while segs:
        line = segs.pop()
        changed = True
        while changed:
            changed = False
            for k, s in enumerate(segs):
                if math.dist(s[0], line[-1]) < 1e-12:
                    line.append(s[1])
                elif math.dist(s[1], line[-1]) < 1e-12:
                    line.append(s[0])
                elif math.dist(s[0], line[0]) < 1e-12:
                    line.insert(0, s[1])
                elif math.dist(s[1], line[0]) < 1e-12:
                    line.insert(0, s[0])
                else:
                    continue
                segs.pop(k)
                changed = True
                break
        lines.append(line)
    return lines


def solve(p: FieldParams) -> Figure:
    charges = [c for c in _charges(p) if c[2] != 0]
    span = max(p.separation, 0.1) * 1.6
    bounds = ((-span, -span * 0.75), (span, span * 0.75))
    step = span / 160
    r0 = span / 40
    layers = []
    qmax = max(abs(q) for _, _, q in charges)
    # field lines from positive charges (or from negative ones, traced backwards, if none is positive)
    sources = [c for c in charges if c[2] > 0] or charges
    sign = 1.0 if any(q > 0 for _, _, q in charges) else -1.0
    for cx, cy, q in sources:
        n = max(6, round(16 * abs(q) / qmax))
        for k in range(n):
            a = 2 * math.pi * (k + 0.5) / n
            pts = _line(charges, (cx + r0 * math.cos(a), cy + r0 * math.sin(a)), sign, bounds, step, r0 * 0.8)
            pts = pts[::2] + [pts[-1]]
            if sign < 0:
                pts.reverse()  # traced backwards from a negative charge: the field points the other way
            cut = max(2, int(len(pts) * 0.35))
            layers.append(Line(points=pts[: cut + 1], role="field", width=1.2, arrow=True))
            layers.append(Line(points=pts[cut:], role="field", width=1.2))
    # equipotentials
    xs = np.linspace(bounds[0][0], bounds[1][0], 121)
    ys = np.linspace(bounds[0][1], bounds[1][1], 91)
    X, Y = np.meshgrid(xs, ys)
    V = np.zeros_like(X)
    for cx, cy, q in charges:
        R = np.hypot(X - cx, Y - cy)
        R[R < r0 * 0.5] = np.nan
        V += K * q / R
    vref = K * qmax / (span * 0.25)
    for level in [vref * f for f in (-2, -1, -0.5, -0.25, 0.25, 0.5, 1, 2)] + ([0.0] if any(q < 0 for _, _, q in charges) and any(q > 0 for _, _, q in charges) else []):
        for line in _contours(xs, ys, V, level):
            if len(line) > 3:
                layers.append(Line(points=line, role="equipotential", style="dashed", width=1))
    for cx, cy, q in charges:
        layers.append(Circle(center=(cx, cy), r=10, px=True, role="particle", label="+" if q > 0 else "−"))
        layers.append(Text(at=(cx, cy - span * 0.09), text=f"{q * 1e6:+.3g} µC", role="label"))

    # checks
    checks = []
    for k, (cx, cy, q) in enumerate(charges):
        rr = min([math.hypot(cx - ox, cy - oy) for ox, oy, _ in charges if (ox, oy) != (cx, cy)] + [span]) * 0.3
        # Gauss's law in 3D: a sphere around the charge (the charges lie in the plane z = 0)
        flux3 = _sphere_flux(charges, (cx, cy), rr)
        err = abs(flux3 - q / EPS0) / abs(q / EPS0)
        checks.append(FigureCheck(name=f"Gauss's law around charge {k + 1}: flux = q/ε₀", ok=err < 1e-4, value=err, tolerance=1e-4, detail="numerical surface integral over a sphere"))
    worst = 0.0
    for sx, sy in ((0.0, span * 0.3), (span * 0.5, span * 0.2), (-span * 0.4, -span * 0.35)):
        if any(math.hypot(sx - cx, sy - cy) < r0 for cx, cy, _ in charges):
            continue
        hstep = span * 1e-5
        gx = -(potential(charges, sx + hstep, sy) - potential(charges, sx - hstep, sy)) / (2 * hstep)
        gy = -(potential(charges, sx, sy + hstep) - potential(charges, sx, sy - hstep)) / (2 * hstep)
        ex, ey = field(charges, sx, sy)
        worst = max(worst, math.hypot(gx - ex, gy - ey) / math.hypot(ex, ey))
    checks.append(FigureCheck(name="E = −∇V at sample points", ok=worst < 1e-6, value=worst, tolerance=1e-6, detail="finite differences of V against Coulomb's law"))

    probe = (0.0, span * 0.3)
    ex, ey = field(charges, *probe)
    readouts = [
        *(Readout(id=f"q{k + 1}", label=f"charge {k + 1}", value=q * 1e6, unit="µC", source="input") for k, (_, _, q) in enumerate(charges)),
        Readout(id="separation", label="separation", value=p.separation if len(charges) > 1 else None, unit="m", source="input"),
        Readout(id="E_probe", label="field strength at the marked point", value=math.hypot(ex, ey), unit="V/m", source="result"),
        Readout(id="V_probe", label="potential at the marked point", value=potential(charges, *probe), unit="V", source="result"),
    ]
    layers.append(Circle(center=probe, r=4, px=True, role="guide", label="P"))
    layers.append(Text(at=(probe[0] + span * 0.04, probe[1] + span * 0.04), text="P", role="label", anchor="start"))
    return Figure(
        engine="fields",
        title={"dipole": "Electric dipole", "like_charges": "Two like charges", "single": "A point charge", "unequal": "Two charges"}[p.arrangement],
        caption="Solid lines: field lines (direction of the force on a + charge). Dashed: equipotentials.",
        axes=Axes(x_label="x", y_label="y", bounds=bounds, equal=True, grid=False),
        layers=layers,
        readouts=readouts,
        checks=checks,
        notes=["Point charges in a vacuum, shown in the plane that contains them.", "Line density shows field strength only roughly; the readouts give the values."],
    )


def _sphere_flux(charges, centre, rr, n_theta=120, n_phi=240):
    """∮ E·dA over a sphere of radius rr around `centre` (in the plane z = 0 of the charges)."""
    cx, cy = centre
    total = 0.0
    for i in range(n_theta):
        th = math.pi * (i + 0.5) / n_theta
        st, ct = math.sin(th), math.cos(th)
        for j in range(n_phi):
            ph = 2 * math.pi * (j + 0.5) / n_phi
            nx, ny, nz = st * math.cos(ph), st * math.sin(ph), ct
            x, y, z = cx + rr * nx, cy + rr * ny, rr * nz
            ex = ey = ez = 0.0
            for qx, qy, q in charges:
                dx, dy, dz = x - qx, y - qy, z
                r2 = dx * dx + dy * dy + dz * dz
                r3 = r2 * math.sqrt(r2)
                ex += K * q * dx / r3
                ey += K * q * dy / r3
                ez += K * q * dz / r3
            total += (ex * nx + ey * ny + ez * nz) * rr * rr * st * (math.pi / n_theta) * (2 * math.pi / n_phi)
    return total


ENGINE = Engine(
    name="fields",
    title="Electric field map",
    description="Field lines and equipotentials of point charges, checked with Gauss's law.",
    sections=("electrostatics.fields.electric_field", "electrostatics.potential.potential", "electrostatics.charge.coulomb"),
    params=FieldParams,
    solve=solve,
    sliders=(
        Slider("q1_uc", "charge 1", "µC", -10, 10, 0.5),
        Slider("q2_uc", "charge 2 (two charges)", "µC", -10, 10, 0.5),
        Slider("separation", "separation", "m", 0.05, 1.0, 0.01),
    ),
    choices={"arrangement": (("dipole", "Dipole"), ("like_charges", "Like charges"), ("single", "Single charge"), ("unequal", "Any two charges"))},
)
