"""The scene graph: the contract between the physics, visualization and teaching engines.

Three layers, never mixed:
- physical: what exists and what acts on it, in SI units and explicit frames;
- visual: how to draw it (geometry, material, opacity, arrow display scale);
- educational: inputs and results with ids, worked steps, and the lesson.

Display sizes never change physical values: a force record keeps its true
vector and magnitude; how long its arrow is drawn lives in the visual layer.
Mirrored in frontend/src/scene/SceneGraph.ts. Bump SCHEMA_VERSION on any change.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = "1.4"

Vec3 = tuple[float, float, float]
Quat4 = tuple[float, float, float, float]

ObjectType = Literal[
    "block", "ball", "incline", "ground", "table", "cable", "anchor", "ring", "beam", "pin", "roller", "pulley", "rope", "pivot", "spring", "weight",
    "tube",  # a vacuum tube (glass chamber)
]
ForceKind = Literal["gravity", "normal", "friction", "tension", "applied", "reaction", "spring"]
ForceStatus = Literal["unique", "bounded", "indeterminate", "unavailable"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FrameModel(Strict):
    id: str
    origin: Vec3
    axes: tuple[Vec3, Vec3, Vec3]  # the frame's x, y, z axes in world coordinates
    label: str = ""


# --- Physical layer ------------------------------------------------------------


class PhysicalObject(Strict):
    id: str
    type: ObjectType
    position: Vec3  # world, m (centre, or a documented reference point for the type)
    orientation: Quat4 = (1.0, 0.0, 0.0, 0.0)
    dimensions: dict[str, float] = Field(default_factory=dict)  # m, or degrees for keys ending in _deg
    mass: float | None = None
    dynamic: bool = False  # True: its pose follows the timeline
    label: str = ""


class ForceRecord(Strict):
    id: str
    kind: ForceKind
    body: str
    offset: Vec3  # application point relative to the body's position (it moves with the body)
    vector: Vec3  # N, world
    magnitude: float
    status: ForceStatus = "unique"
    range: tuple[float | None, float | None] | None = None  # when not unique
    symbol: str = ""  # W, N, f_s, T₁ ...
    label: str = ""
    regimes: list[str] | None = None  # shown only while the motion is in these regimes (None: always)
    result_id: str | None = None  # the result that holds its magnitude
    varies: bool = False  # True: its vector changes with time; the timeline samples carry it (vector here = the largest)


class ConstraintRecord(Strict):
    id: str
    type: Literal["contact", "rope", "hinge", "pin", "roller", "path", "fixed"]
    bodies: list[str]
    point: Vec3 | None = None
    normal: Vec3 | None = None
    label: str = ""


class PhysicalLayer(Strict):
    objects: list[PhysicalObject]
    forces: list[ForceRecord]
    constraints: list[ConstraintRecord] = Field(default_factory=list)


# --- Visual layer --------------------------------------------------------------


class VisualObject(Strict):
    id: str  # same id as the physical object
    geometry: str
    material: str
    opacity: float = 1.0
    asset: str | None = None  # a GLB model, with procedural geometry as the fallback


class ForceDisplay(Strict):
    force_id: str
    length: float  # drawn length, m (display only)
    capped: bool = False  # drawn shorter than its scale would give, with a break mark


class VisualLayer(Strict):
    objects: list[VisualObject]
    forces: list[ForceDisplay]
    newtons_per_metre: float  # the scene's single arrow scale, shown in the legend
    bounds: tuple[Vec3, Vec3]  # scene box, for the camera
    # the size of the things being explained (m), for arrow thickness, labels and effects, when it is much
    # smaller than the scene box (a ball in a 10 m drop). None: the scene box size. A visual value only.
    detail_scale: float | None = None


# --- Educational layer -----------------------------------------------------------


class Quantity(Strict):
    id: str
    symbol: str
    name: str
    value: float | None
    unit: str
    source: Literal["input", "result"]
    status: ForceStatus = "unique"
    range: tuple[float | None, float | None] | None = None
    note: str = ""
    key: bool = False  # one of the answers the student should see first


class Step(Strict):
    id: str
    title: str
    text: str
    equation: str = ""  # symbolic, e.g. "a = g(sinθ − μk·cosθ)"
    substituted: str = ""  # the same with the numbers in, written by code
    equation_tex: str = ""  # the same two, as TeX for typeset panels (written by code too)
    substituted_tex: str = ""
    result_ids: list[str] = Field(default_factory=list)
    show: list[str] = Field(default_factory=list)  # object / force / constraint ids it is about
    key: bool = False  # a key equation, shown as a panel in analytical view


class Regime(Strict):
    name: str  # e.g. "static hold", "kinetic sliding"
    reason: str
    threshold: str = ""  # where it would change, from the solver, e.g. "slides above θ = 21.8°"


class Component(Strict):
    axis: Literal["x", "y", "z"]  # of the frame
    result_id: str  # the result holding its size (the label shows that, not a number worked out by the renderer)
    symbol: str


class Decomposition(Strict):
    """How a force splits along a frame's axes: drawn by VectorDecomposition, numbers from results."""

    force: str
    frame: str
    components: list[Component]
    angle_symbol: str = ""  # the angle marked between the force and an axis, e.g. θ
    angle_result_id: str | None = None


class Annotation(Strict):
    """A labelled marking on the scene: what the problem stated or what the solver found.

    The value shown always comes from an input or result id; the geometry is in world coordinates
    (or, with `follows`, relative to that body's position).
    """

    id: str
    kind: Literal["label", "dimension", "arc"]
    quantity_id: str | None = None  # the input or result whose value is shown
    text: str = ""  # shown before the value, e.g. "θ ="
    caption: str = ""  # small caps line under it, e.g. "SLOPE ANGLE"
    points: list[Vec3] = Field(default_factory=list)  # polyline for a dimension or an arc
    anchor: Vec3 = (0.0, 0.0, 0.0)
    follows: str | None = None  # a body id: the anchor moves with it


class Series(Strict):
    id: str
    label: str
    body: str | None = None
    style: Literal["solid", "dashed"] = "solid"
    color: str = "velocity"  # a palette key, not a colour
    t: list[float]
    y: list[float]


class GraphDefinition(Strict):
    """A graph of solver output against time, linked to the playback clock."""

    id: str
    title: str
    x_label: str
    x_unit: str
    y_label: str
    y_unit: str
    series: list[Series]
    guides: list[dict] = Field(default_factory=list)  # horizontal reference lines: {y, label, quantity_id}


class EducationalLayer(Strict):
    inputs: list[Quantity]
    results: list[Quantity]
    steps: list[Step]
    regime: Regime
    lesson: list[dict] = Field(default_factory=list)  # EducationalAction dumps (teaching.actions), validated there
    predictions: list[dict] = Field(default_factory=list)  # prediction questions (teaching.predictions)
    decompositions: list[Decomposition] = Field(default_factory=list)
    annotations: list[Annotation] = Field(default_factory=list)
    graphs: list[GraphDefinition] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)  # what the model assumes, stated to the student


# --- Timeline ---------------------------------------------------------------------


class BodySample(Strict):
    p: Vec3
    v: Vec3
    a: Vec3
    q: Quat4
    w: Vec3


class Sample(Strict):
    t: float
    bodies: dict[str, BodySample]
    energy: dict[str, float] = Field(default_factory=dict)
    forces: dict[str, Vec3] = Field(default_factory=dict)  # vectors of forces that vary with time (N)


class SegmentModel(Strict):
    regime: str
    t0: float
    t1: float
    samples: list[Sample]


class EventModel(Strict):
    id: str
    time: float
    type: str
    description: str
    bodies: list[str]
    from_regime: str
    to_regime: str
    pre: Sample
    post: Sample


class TimelineModel(Strict):
    segments: list[SegmentModel]
    events: list[EventModel]
    t_end: float
    stop_reason: str


class CheckModel(Strict):
    name: str
    ok: bool
    value: float
    tolerance: float
    detail: str = ""


class SceneGraph(Strict):
    schema_version: str = SCHEMA_VERSION
    family: str
    title: str
    frames: list[FrameModel]
    physical: PhysicalLayer
    visual: VisualLayer
    educational: EducationalLayer
    timeline: TimelineModel | None = None
    checks: list[CheckModel] = Field(default_factory=list)
