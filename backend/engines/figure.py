"""The 2D figure: the contract between a specialized engine and the renderer.

Coordinates are physical (SI, or the engine's stated unit) in a right-handed x–y plane; the renderer
maps them to the screen. A figure carries:
- static layers of primitives (lines, arrows, circles, polygons, text, field samples);
- optional animation: frames of named moving primitives on a time axis;
- readouts: values from the engine (inputs or results), each with its source;
- controls: the engine's inputs, for sliders (changing one re-runs the engine);
- checks: the engine's validation, with values and tolerances.
Every number shown is a readout or a check; the renderer never computes physics.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

P2 = tuple[float, float]
Style = Literal["solid", "dashed", "dotted"]
Role = Literal["object", "image", "ray", "virtual", "axis", "surface", "force", "field", "equipotential", "current", "wire", "component", "particle", "trajectory", "wave", "envelope", "guide", "body", "label"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Line(Strict):
    kind: Literal["line"] = "line"
    id: str = ""
    points: list[P2]
    role: Role = "guide"
    style: Style = "solid"
    width: float = 1.5  # px
    label: str = ""
    arrow: bool = False  # an arrowhead at the last point (a ray's direction, a current)


class Circle(Strict):
    kind: Literal["circle"] = "circle"
    id: str = ""
    center: P2
    r: float  # in figure units; when `px` is true, in screen pixels
    px: bool = False
    role: Role = "body"
    fill: bool = True
    label: str = ""


class Polygon(Strict):
    kind: Literal["polygon"] = "polygon"
    id: str = ""
    points: list[P2]
    role: Role = "surface"
    fill: bool = True
    label: str = ""


class Text(Strict):
    kind: Literal["text"] = "text"
    id: str = ""
    at: P2
    text: str
    role: Role = "label"
    anchor: Literal["start", "middle", "end"] = "middle"


class Component(Strict):
    """A circuit symbol drawn between two points: resistor, cell, lamp, switch, meter."""

    kind: Literal["component"] = "component"
    id: str
    type: Literal["resistor", "cell", "lamp", "ammeter", "voltmeter", "capacitor", "switch"]
    a: P2
    b: P2
    label: str = ""
    value: str = ""


Primitive = Line | Circle | Polygon | Text | Component


class Readout(Strict):
    id: str
    label: str
    value: float | None
    unit: str
    source: Literal["input", "result"]
    note: str = ""


class Control(Strict):
    id: str  # the engine parameter it sets
    label: str
    unit: str
    min: float
    max: float
    step: float
    value: float


class FigureCheck(Strict):
    name: str
    ok: bool
    value: float
    tolerance: float
    detail: str = ""


class Animation(Strict):
    """Positions of named primitives over time: frames[k][id] = new points (lines) or [center] (circles)."""

    t: list[float]
    frames: list[dict[str, list[P2]]]
    loop: bool = True
    time_unit: str = "s"


class Axes(Strict):
    x_label: str = ""
    y_label: str = ""
    x_unit: str = "m"
    y_unit: str = "m"
    equal: bool = True  # equal scale on both axes (geometry); False for graphs
    bounds: tuple[P2, P2]  # (xmin, ymin), (xmax, ymax)
    grid: bool = True
    show_axes: bool = True


class Figure(Strict):
    engine: str
    title: str
    caption: str = ""
    axes: Axes
    layers: list[Primitive] = Field(default_factory=list)
    animation: Animation | None = None
    readouts: list[Readout] = Field(default_factory=list)
    controls: list[Control] = Field(default_factory=list)
    checks: list[FigureCheck] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)  # assumptions and the model used
    graphs: list[dict] = Field(default_factory=list)  # optional x–y graphs: {title, x_label, y_label, series: [{label, points, style}]}
