"""Ray optics: thin lenses and spherical mirrors, by tracing the three principal rays.

Convention: real-is-positive. The optical axis is y = 0; the lens or mirror is at x = 0 and the object
stands at x = −u (u > 0) with its tip at height h. f > 0 for a converging lens or a concave mirror,
f < 0 for a diverging lens or a convex mirror. Paraxial rays; a mirror is drawn flat at its vertex.

The image is found twice, independently: by intersecting two traced rays, and from the equation
1/f = 1/u + 1/v with m = −v/u. The two must agree (a check on every figure).
"""

import math
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from .base import Engine, Slider
from .figure import Axes, Circle, Figure, FigureCheck, Line, Polygon, Readout, Text

Element = Literal["converging_lens", "diverging_lens", "concave_mirror", "convex_mirror"]


class OpticsParams(BaseModel):
    element: Element = "converging_lens"
    focal_length: float = Field(0.10, gt=0.005, le=2.0)  # magnitude, m; the sign comes from the element
    object_distance: float = Field(0.30, gt=0.005, le=5.0)
    object_height: float = Field(0.03, gt=0.001, le=1.0)

    @model_validator(mode="after")
    def _not_at_focus(self) -> "OpticsParams":
        if abs(self.object_distance - self.focal_length) < 1e-6 and self.element in ("converging_lens", "concave_mirror"):
            raise ValueError("the object is exactly at the focal point: the image is at infinity")
        return self

    @property
    def mirror(self) -> bool:
        return self.element.endswith("mirror")

    @property
    def f(self) -> float:
        return self.focal_length if self.element in ("converging_lens", "concave_mirror") else -self.focal_length


def _intersect(p1, d1, p2, d2):
    """Where two lines p + s·d meet (None if parallel)."""
    det = d1[0] * (-d2[1]) - d1[1] * (-d2[0])
    if abs(det) < 1e-15:
        return None
    rx, ry = p2[0] - p1[0], p2[1] - p1[1]
    s = (rx * (-d2[1]) - ry * (-d2[0])) / det
    return (p1[0] + s * d1[0], p1[1] + s * d1[1])


def solve(p: OpticsParams) -> Figure:
    u, h, f = p.object_distance, p.object_height, p.f
    v = 1 / (1 / f - 1 / u)  # the equation
    m = -v / u
    hi = m * h
    tip = (-u, h)
    # image position in the figure: lenses put real images on the far side (x = +v); mirrors in front (x = −v)
    img_x = -v if p.mirror else v
    span = max(u, abs(img_x), 2 * abs(f), 0.05) * 1.25
    # a lens shows both sides; a mirror shows what's in front, plus a virtual image behind it if there is one
    x_min, x_max = -span, (span if not p.mirror else max(0.25 * span, 1.2 * img_x))
    y_ext = max(h, abs(hi), 0.02) * 1.8

    layers = []
    # optical axis, element, focal points
    layers.append(Line(points=[(x_min, 0.0), (x_max, 0.0)], role="axis", style="dashed", width=1))
    if p.mirror:
        layers.append(Line(id="element", points=[(0.0, -y_ext * 0.9), (0.0, y_ext * 0.9)], role="surface", width=3, label="concave mirror" if f > 0 else "convex mirror"))
        # a hint of the curvature (paraxial: the mirror is treated as flat at its vertex)
        bow = -0.06 * span if f > 0 else 0.06 * span  # concave curves towards the object, convex away
        ys = [(-1 + 2 * k / 20) * y_ext * 0.9 for k in range(21)]
        layers.append(Line(points=[(bow * (y / (y_ext * 0.9)) ** 2, y) for y in ys], role="surface", style="dotted", width=1))
    else:
        layers.append(Line(id="element", points=[(0.0, -y_ext * 0.9), (0.0, y_ext * 0.9)], role="surface", width=3, label="converging lens" if f > 0 else "diverging lens"))
    for fx, name in (((-f, "F"), (-2 * f, "2F")) if p.mirror else ((-f, "F"), (f, "F′"), (-2 * f, "2F"), (2 * f, "2F′"))):
        if x_min <= fx <= x_max:
            layers.append(Circle(center=(fx, 0.0), r=3, px=True, role="guide"))
            layers.append(Text(at=(fx, -y_ext * 0.12), text=name, role="label"))

    # the object
    layers.append(Line(id="object", points=[(-u, 0.0), tip], role="object", width=3, arrow=True, label="object"))

    # the three principal rays: (start, hit point on the element, direction after)
    rays = []
    if p.mirror:
        rays.append((tip, (0.0, h), (-math.copysign(1, f) * f, -math.copysign(1, f) * h)))  # parallel → through (or from) F
        rays.append((tip, (0.0, 0.0), (-u, -h)))  # at the vertex: reflected symmetrically
        y_hit = -h * f / (u - f) if abs(u - f) > 1e-12 else None
        if y_hit is not None:
            rays.append((tip, (0.0, y_hit), (-1.0, 0.0)))  # aimed at F → leaves parallel
    else:
        rays.append((tip, (0.0, h), (math.copysign(1, f) * f, -math.copysign(1, f) * h)))  # parallel → through (or from) F′
        rays.append((tip, (0.0, 0.0), (u, -h)))  # through the centre: undeviated
        y_hit = -h * f / (u - f) if abs(u - f) > 1e-12 else None
        if y_hit is not None:
            rays.append((tip, (0.0, y_hit), (1.0, 0.0)))  # aimed at F → leaves parallel
    far = 4 * span
    for k, (a, hit, d) in enumerate(rays):
        n = math.hypot(*d)
        d = (d[0] / n, d[1] / n)
        end = (hit[0] + d[0] * far, hit[1] + d[1] * far)
        layers.append(Line(id=f"ray{k}", points=[a, hit, end], role="ray", width=1.6, arrow=True))
        # virtual images: the rays seem to come from behind; draw their extensions dashed
        if (not p.mirror and v < 0) or (p.mirror and v < 0):
            back = (hit[0] - d[0] * far, hit[1] - d[1] * far)
            layers.append(Line(points=[hit, back], role="virtual", style="dashed", width=1))

    # the image, from the traced rays (rays 0 and 1, extended both ways)
    d0 = rays[0][2]
    d1 = rays[1][2]
    traced = _intersect(rays[0][1], d0, rays[1][1], d1)
    real = v > 0
    layers.append(Line(id="image", points=[(img_x, 0.0), (img_x, hi)], role="image" if real else "virtual", style="solid" if real else "dashed", width=3, arrow=True, label="image"))

    checks = []
    if traced is not None:
        err = math.hypot(traced[0] - img_x, traced[1] - hi) / max(abs(img_x), abs(hi), 1e-9)
        checks.append(FigureCheck(name="traced rays meet where the lens equation puts the image", ok=err < 1e-9, value=err, tolerance=1e-9, detail="ray intersection vs 1/f = 1/u + 1/v"))
    if len(rays) == 3:
        third = _intersect(rays[0][1], d0, rays[2][1], rays[2][2])
        if third is not None:
            err3 = math.hypot(third[0] - img_x, third[1] - hi) / max(abs(img_x), abs(hi), 1e-9)
            checks.append(FigureCheck(name="the third ray meets there too", ok=err3 < 1e-9, value=err3, tolerance=1e-9))

    nature = ("real" if real else "virtual") + ", " + ("inverted" if m < 0 else "upright") + ", " + ("magnified" if abs(m) > 1 else "diminished" if abs(m) < 1 else "same size")
    readouts = [
        Readout(id="focal_length", label="focal length f", value=f, unit="m", source="input"),
        Readout(id="object_distance", label="object distance u", value=u, unit="m", source="input"),
        Readout(id="object_height", label="object height", value=h, unit="m", source="input"),
        Readout(id="image_distance", label="image distance v", value=v, unit="m", source="result", note="negative: a virtual image on the same side as the object" if v < 0 and not p.mirror else ("negative: behind the mirror (virtual)" if v < 0 else "")),
        Readout(id="magnification", label="magnification m", value=m, unit="", source="result"),
        Readout(id="image_height", label="image height", value=hi, unit="m", source="result"),
    ]
    caption = f"The image is {nature}."
    return Figure(
        engine="optics",
        title={"converging_lens": "Converging lens", "diverging_lens": "Diverging lens", "concave_mirror": "Concave mirror", "convex_mirror": "Convex mirror"}[p.element],
        caption=caption,
        axes=Axes(x_label="distance along the axis", y_label="height", bounds=((x_min, -y_ext), (x_max, y_ext)), equal=False, grid=True),
        layers=layers,
        readouts=readouts,
        checks=checks,
        notes=["Thin lens (or spherical mirror), paraxial rays.", "Real-is-positive sign convention.", "The rays are traced; the image is also found from 1/f = 1/u + 1/v, and the two agree."],
    )


ENGINE = Engine(
    name="optics",
    title="Ray diagrams",
    description="Thin lenses and mirrors: trace the principal rays and find the image.",
    sections=("optics.lenses.thin_lenses", "optics.reflection.curved_mirrors"),
    params=OpticsParams,
    solve=solve,
    sliders=(
        Slider("focal_length", "Focal length |f|", "m", 0.02, 0.5, 0.005),
        Slider("object_distance", "Object distance u", "m", 0.02, 1.5, 0.005),
        Slider("object_height", "Object height", "m", 0.005, 0.1, 0.001),
    ),
    choices={"element": (("converging_lens", "Converging lens"), ("diverging_lens", "Diverging lens"), ("concave_mirror", "Concave mirror"), ("convex_mirror", "Convex mirror"))},
    presets=(("Object beyond 2F", {"element": "converging_lens", "object_distance": 0.3}), ("Magnifying glass", {"element": "converging_lens", "object_distance": 0.06}), ("Shaving mirror", {"element": "concave_mirror", "object_distance": 0.07})),
)
