"""The educational animation language and its validator.

An action can only reveal, focus, play, freeze or narrate. No action type has a
field that could set a force, a position, a constraint or a result: the schema
forbids extra fields, so a lesson that tries is rejected before it reaches the
renderer. Mirrored in frontend/src/teaching/actions.ts.

Clocks:
- lesson: narration, camera and reveals; keeps running while the simulation is paused or scrubbed;
- simulation: tied to a physical moment (`start` is simulation time, s);
- event: fired by a named simulation event (`on_event`).
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from simulation.scene import SceneGraph

ActionType = Literal[
    "show_scene", "focus", "grow_force", "decompose", "highlight_contact", "tighten_rope", "torque_arc",
    "play_motion", "freeze", "ghost", "energy_bars", "moment_gradient", "show_equation", "show_answer", "say", "clear",
    "buddy_point", "buddy_trace",  # Buddy's 3D presence: presentation only
]
Clock = Literal["lesson", "simulation", "event"]
CameraView = Literal["overview", "object_focus", "force_focus", "contact_focus", "top_view", "side_view", "diagram_view"]
Mode = Literal["physical", "diagram", "analytical"]


class ActionParams(BaseModel):
    """Presentation settings only."""

    model_config = ConfigDict(extra="forbid")
    view: CameraView | None = None
    frame: str | None = None  # decompose into this frame's axes
    speed: float | None = Field(default=None, ge=0.1, le=4.0)
    mode: Mode | None = None


class EducationalAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    type: ActionType
    target: str | None = None
    clock: Clock = "lesson"
    start: float | None = Field(default=None, ge=0)  # None: right after the previous action
    on_event: str | None = None
    duration: float = Field(default=1.0, ge=0, le=30)
    say: str = Field(default="", max_length=400)
    params: ActionParams = Field(default_factory=ActionParams)

    @model_validator(mode="after")
    def _clock_fields(self) -> "EducationalAction":
        if self.clock == "event" and not self.on_event:
            raise ValueError("an event-clock action needs on_event")
        if self.clock == "simulation" and self.start is None:
            raise ValueError("a simulation-clock action needs a start time")
        return self


class LessonError(ValueError):
    pass


def _ids(scene: SceneGraph) -> dict[str, set[str]]:
    return {
        "objects": {o.id for o in scene.physical.objects},
        "forces": {f.id for f in scene.physical.forces},
        "contacts": {c.id for c in scene.physical.constraints if c.type == "contact"},
        "ropes": {c.id for c in scene.physical.constraints if c.type == "rope"},
        "frames": {f.id for f in scene.frames},
        "steps": {s.id for s in scene.educational.steps},
        "results": {q.id for q in scene.educational.results} | {q.id for q in scene.educational.inputs},
        "events": {e.id for e in scene.timeline.events} | {e.type for e in scene.timeline.events} if scene.timeline else set(),
        "beams": {o.id for o in scene.physical.objects if o.type == "beam"},
    }


def check_action(a: EducationalAction, scene: SceneGraph) -> None:
    """Raise LessonError if the action refers to something that doesn't exist or isn't ready."""
    ids = _ids(scene)
    focusable = ids["objects"] | ids["forces"] | ids["contacts"] | ids["ropes"]
    need: dict[str, tuple[set[str], str]] = {
        "focus": (focusable, "something in the scene"),
        "grow_force": (ids["forces"], "a force"),
        "decompose": (ids["forces"], "a force"),
        "highlight_contact": (ids["contacts"], "a contact"),
        "tighten_rope": (ids["ropes"], "a rope"),
        "torque_arc": (ids["forces"], "a force"),
        "moment_gradient": (ids["beams"], "a beam"),
        "show_equation": (ids["steps"], "a worked step"),
        "show_answer": (ids["results"], "a result"),
        "buddy_point": (focusable, "something in the scene"),
        "buddy_trace": (ids["forces"], "a force"),
    }
    if a.type in need:
        pool, what = need[a.type]
        if a.target not in pool:
            raise LessonError(f"{a.id}: {a.type} needs {what}, and {a.target!r} isn't one")
    elif a.target is not None and a.type not in ("say", "clear", "show_scene"):
        if a.target not in focusable:
            raise LessonError(f"{a.id}: unknown target {a.target!r}")
    if a.type == "decompose" and a.params.frame not in ids["frames"]:
        raise LessonError(f"{a.id}: decompose needs a coordinate frame, and {a.params.frame!r} isn't one")
    if a.type in ("play_motion", "freeze", "energy_bars", "ghost") and scene.timeline is None:
        raise LessonError(f"{a.id}: {a.type} needs motion, and this problem is static")
    if a.clock == "event" and a.on_event not in ids["events"]:
        raise LessonError(f"{a.id}: no event {a.on_event!r} in this simulation")
    if a.clock == "simulation" and scene.timeline and a.start is not None and a.start > scene.timeline.t_end + 1e-9:
        raise LessonError(f"{a.id}: time {a.start} s is after the motion ends")
    if a.type == "say" and not a.say.strip():
        raise LessonError(f"{a.id}: say needs words")


def validate_lesson(raw: list[dict], scene: SceneGraph) -> list[EducationalAction]:
    """Parse and check every action; any problem rejects the whole lesson."""
    out = []
    for i, item in enumerate(raw):
        try:
            a = EducationalAction.model_validate(item)
        except ValidationError as e:
            raise LessonError(f"action {i}: {e.errors()[0]['msg']} ({'.'.join(str(x) for x in e.errors()[0]['loc'])})") from None
        check_action(a, scene)
        out.append(a)
    return out
