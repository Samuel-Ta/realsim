"""Answering a student's question with a lesson: the AI picks actions, code keeps it honest.

The AI only chooses which of a few presentation actions to play and what to say.
Code then: drops any action whose target isn't in the scene (or whose dependencies
aren't met), drops any line quoting a number the solution doesn't contain, adds
a picture when an answer has none, and declines questions that aren't about the
physics on screen. Every change is reported back to the student.
"""

import re
from typing import Literal

from pydantic import BaseModel, Field

from simulation.scene import SceneGraph

from .actions import EducationalAction, LessonError, check_action

AskAction = Literal["focus", "grow_force", "decompose", "highlight_contact", "play_motion", "show_equation", "show_answer", "say"]
MAX_STEPS = 7

ONLY_THIS_PROBLEM = "I can only help with the physics in this problem. Try asking why it slides, or what friction is doing."

ABOUT_MECHANICS = re.compile(
    r"\b(force\w*|friction\w*|slid\w*|slip\w*|roll\w*|incline|slope|ramp|angle|mass|weigh\w*|normal|gravit\w*|tension|"
    r"accelerat\w*|speed\w*|veloc\w*|fast\w*|slow\w*|energ\w*|block|box|ball|move\w*|motion|stop\w*|hold\w*|stay\w*|"
    r"push\w*|pull\w*|why|newton\w*|static|kinetic|coefficient|μ|mu|component\w*|direction|equation\w*|answer|physics|"
    r"spin\w*|rotat\w*|turn\w*|bottom|top|time|distance|far|long)\b",
    re.I,
)


class AskStep(BaseModel):
    say: str = Field(max_length=300)
    action: AskAction = "say"
    target: str | None = None


class AskScript(BaseModel):
    steps: list[AskStep] = Field(max_length=10)


def evidence(scene: SceneGraph) -> dict:
    """What the AI may use: ids and values from the solution, nothing else."""
    ed = scene.educational
    return {
        "problem": scene.title,
        "regime": {"name": ed.regime.name, "reason": ed.regime.reason, "threshold": ed.regime.threshold},
        "inputs": [{"id": q.id, "symbol": q.symbol, "name": q.name, "value": q.value, "unit": q.unit} for q in ed.inputs],
        "results": [{"id": q.id, "symbol": q.symbol, "name": q.name, "value": None if q.value is None else float(f"{q.value:.4g}"), "unit": q.unit} for q in ed.results],
        "forces": [{"id": f.id, "symbol": f.symbol, "name": f.label, "only_while": f.regimes} for f in scene.physical.forces],
        "contacts": [c.id for c in scene.physical.constraints if c.type == "contact"],
        "steps": [{"id": s.id, "title": s.title} for s in ed.steps],
        "events": [{"id": e.id, "what": e.description} for e in (scene.timeline.events if scene.timeline else [])],
        "has_motion": scene.timeline is not None and any(s.regime != "holds" for s in scene.timeline.segments),
    }


def _numbers(text: str) -> list[float]:
    return [float(n) for n in re.findall(r"\d+(?:\.\d+)?", text)]


def _allowed_numbers(ev: dict) -> list[float]:
    nums: list[float] = []
    for group in ("inputs", "results"):
        for q in ev[group]:
            if q["value"] is not None:
                v = abs(q["value"])
                nums += [v, round(v, 0), round(v, 1), round(v, 2), round(v, 3)]
    for text in [ev["regime"]["reason"], ev["regime"]["threshold"], *[e["what"] for e in ev["events"]]]:
        nums += _numbers(text)
    return nums


def _unsupported(text: str, allowed: list[float]) -> bool:
    for n in _numbers(text):
        if n in (0, 1, 2) and len(str(n)) <= 3:  # counting words ("two forces") and trivial numbers
            continue
        if not any(abs(n - a) <= max(0.006, 0.006 * abs(a)) for a in allowed):
            return True
    return False


# A spoken line that names something on screen gets that picture. This only chooses what to show;
# the physics shown is the solver's.
_WORDS_TO_PICTURES = [
    (re.compile(r"\b(decompos\w*|split\w*|components?|part of (that|the|its) (pull|weight))\b", re.I), "decompose"),
    (re.compile(r"\bfriction\b", re.I), "highlight_contact"),
    (re.compile(r"\bnormal force\b", re.I), "grow_force:N"),
    (re.compile(r"\b(gravity|weight)\b", re.I), "grow_force:W"),
    (re.compile(r"\b(accelerat\w*|speeds? up|slides? down|rolls? down|watch)\b", re.I), "play_motion"),
]


def _pictures_for_words(actions: list[EducationalAction], scene: SceneGraph) -> tuple[list[EducationalAction], int]:
    used: set[str] = {a.type if a.type != "grow_force" else f"grow_force:{a.target}" for a in actions}
    decomp = scene.educational.decompositions[0] if scene.educational.decompositions else None
    contact = next((c.id for c in scene.physical.constraints if c.type == "contact"), None)
    forces = {f.id for f in scene.physical.forces}
    moving = scene.timeline is not None and any(s.regime != "holds" for s in scene.timeline.segments)
    # the motion goes with the last line that describes it, so it plays after the explanation
    motion_line = max((i for i, a in enumerate(actions) if a.type == "say" and _WORDS_TO_PICTURES[-1][0].search(a.say)), default=None)
    out, matched = [], 0
    for i, a in enumerate(actions):
        if a.type != "say":
            out.append(a)
            continue
        new = None
        for pattern, picture in _WORDS_TO_PICTURES:
            if picture in used or not pattern.search(a.say):
                continue
            if picture == "play_motion" and i != motion_line:
                continue
            if picture == "decompose" and decomp:
                new = a.model_copy(update={"type": "decompose", "target": decomp.force, "params": a.params.model_copy(update={"frame": decomp.frame})})
            elif picture == "highlight_contact" and contact:
                new = a.model_copy(update={"type": "highlight_contact", "target": contact})
            elif picture.startswith("grow_force:") and picture.split(":")[1] in forces:
                new = a.model_copy(update={"type": "grow_force", "target": picture.split(":")[1]})
            elif picture == "play_motion" and moving:
                new = a.model_copy(update={"type": "play_motion", "params": a.params.model_copy(update={"speed": 0.5})})
            if new:
                used.add(picture)
                break
        if new:
            check_action(new, scene)
            matched += 1
        out.append(new or a)
    return out, matched


def to_lesson(script: AskScript, scene: SceneGraph, question: str) -> tuple[list[dict], list[str]]:
    """Turn the AI's script into a validated lesson, applying RealSim's rules. Returns (lesson, what changed)."""
    ev = evidence(scene)
    allowed = _allowed_numbers(ev)
    guards: list[str] = []
    frames = {d.force: d.frame for d in scene.educational.decompositions}
    actions: list[EducationalAction] = []
    dropped_targets = dropped_numbers = 0
    for i, s in enumerate(script.steps[:MAX_STEPS]):
        if _unsupported(s.say, allowed):
            dropped_numbers += 1
            continue
        params: dict = {}
        if s.action == "decompose":
            frame = frames.get(s.target or "")
            if not frame:
                dropped_targets += 1
                continue
            params["frame"] = frame
        if s.action == "play_motion":
            params["speed"] = 0.5
        a = EducationalAction(id=f"q{i + 1}", type=s.action, target=s.target if s.action not in ("say", "play_motion") else None, say=s.say, params=params, duration=1.2)
        try:
            check_action(a, scene)
        except LessonError:
            dropped_targets += 1
            if s.say.strip():  # keep the words, without the picture that pointed at nothing
                actions.append(EducationalAction(id=f"q{i + 1}", type="say", say=s.say, duration=1.2))
            continue
        actions.append(a)
    if dropped_targets:
        guards.append(f"Removed {dropped_targets} drawing(s) pointing at something that isn't in this problem.")
    if dropped_numbers:
        guards.append(f"Removed {dropped_numbers} line(s) quoting numbers that aren't in the solution.")

    actions, matched = _pictures_for_words(actions, scene)
    if matched:
        guards.append(f"RealSim matched {matched} spoken line(s) with the picture they describe.")

    draws = [a for a in actions if a.type != "say"]
    if not draws and not ABOUT_MECHANICS.search(question):
        return [EducationalAction(id="q1", type="say", say=ONLY_THIS_PROBLEM).model_dump(exclude_none=True)], [*guards, "That wasn't about this problem, so RealSim didn't answer it."]
    if not draws:
        # an answer about the physics with nothing to look at: show the forces on the body first
        lead = [EducationalAction(id="q0", type="focus", target="body", params={"view": "object_focus"}, duration=1.0)]
        lead += [EducationalAction(id=f"q0{f.id}", type="grow_force", target=f.id, duration=0.6) for f in scene.physical.forces if f.regimes is None]
        actions = [*lead, *actions]
        guards.append("RealSim added a picture to go with the answer.")
    if not actions:
        actions = [EducationalAction(id="q1", type="say", say="I couldn't answer that from this solution. Try asking about the forces or the motion.")]
    return [a.model_dump(exclude_none=True) for a in actions], guards
