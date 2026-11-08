"""RealSim Buddy: explanations made of speech and drawing, on the student's own video.

A script is a list of steps, each something to say and something to draw from a
fixed set of actions. The frontend draws every action from the measurement, so
a script can only choose and order correct pictures, never invent one.

tour() builds a walk-through in code: instant, and independent of any AI.
check_script() applies Buddy's rules to a script an LLM wrote.
"""

import re

from comparison import candidate_causes
from schemas import BuddyStep, CompareResponse, FlightFit

MAX_STEPS = 7
MOMENTS = ("launch", "top", "middle", "landing")
SUFFICIENCY_CHECKS = {"trials", "frames"}  # about how much data there is, not about what happened


def _hms(v: float, unit: str) -> str:
    return f"{v:.2f} {unit}"


def tour(comp: CompareResponse, fit: FlightFit) -> list[BuddyStep]:
    """A walk through this measurement: what happened, the physics, then the comparison."""
    v0, g = fit.v0, fit.g
    steps = [
        BuddyStep(say="Here's your ball, in slow motion. The dots are where RealSim found it in each frame.", action="play"),
        BuddyStep(
            say=f"Let's stop it mid-flight. Sideways, nothing pushes it, so it keeps moving at {_hms(v0.value, 'metres per second')}.",
            action="freeze",
            target="middle",
        ),
        BuddyStep(
            say="Its velocity has two parts: this blue one stays the same, and this pink one keeps growing as it falls.",
            action="velocity",
        ),
        BuddyStep(
            say=f"Gravity is why. RealSim measured it at {g.value:.2f}, give or take {g.sigma:.2f}, metres per second squared.",
            action="gravity",
        ),
        BuddyStep(say="The dashed path is what the textbook predicted, using the numbers in your problem.", action="ghost"),
    ]
    off = sorted((r for r in comp.rows if r.verdict != "agrees"), key=lambda r: -abs(r.z))
    if off:
        r = off[0]
        how = "lower" if r.difference < 0 else "higher"
        pct = f" by {abs(100 * r.relative):.0f} percent" if r.relative is not None else ""
        name = r.quantity[0].lower() + r.quantity[1:]
        steps.append(BuddyStep(say=f"Here's the biggest gap, in the {name}: it measured {how} than predicted{pct}. That's what to investigate.", action="row", target=r.id))
    else:
        row = next((r for r in comp.rows if r.id == "g"), comp.rows[0])
        steps.append(BuddyStep(say="Prediction and measurement agree here, within the uncertainty. At this precision, the textbook model holds.", action="row", target=row.id))
    flagged = next((c for c in comp.checks if c.status == "flag" and c.id not in SUFFICIENCY_CHECKS), None)
    if flagged:
        steps.append(BuddyStep(say=f"One more thing RealSim noticed: {flagged.title.lower()}.", action="check", target=flagged.id))
    return steps[:MAX_STEPS]


def check_script(steps: list[BuddyStep], comp: CompareResponse) -> tuple[list[BuddyStep], list[str]]:
    """Keep only steps that can be drawn truthfully. Returns (steps, what was changed)."""
    rows = {r.id for r in comp.rows}
    checks = {c.id for c in comp.checks}
    kept: list[BuddyStep] = []
    dropped = 0
    for step in steps:
        target = step.target.strip() if step.target else None
        if step.action == "row" and target not in rows:
            dropped += 1
            continue
        if step.action == "check" and target not in checks:
            dropped += 1
            continue
        if step.action == "freeze" and target not in MOMENTS:
            target = "middle"
        if step.action not in ("row", "check", "freeze"):
            target = None
        if not step.say.strip():
            dropped += 1
            continue
        kept.append(step.model_copy(update={"target": target}))
    guards = [f"Removed {dropped} step(s) pointing at something that isn't in your measurement."] if dropped else []
    if len(kept) > MAX_STEPS:
        guards.append(f"Kept the first {MAX_STEPS} steps.")
        kept = kept[:MAX_STEPS]
    return kept, guards


ONLY_THIS_EXPERIMENT = (
    "I can only help with this experiment. Try asking why it landed where it did, or why it speeds up as it falls."
)
HEDGE = re.compile(r"\b(may|might|could|possibly|perhaps|consistent with)\b", re.I)
ABOUT_THE_EXPERIMENT = re.compile(
    r"\b(ball|marble|land\w*|fall\w*|fell|drop\w*|speed\w*|veloc\w*|fast\w*|slow\w*|gravit\w*|accel\w*|predict\w*"
    r"|measur\w*|table|height|path|curv\w*|trajectory|parabol\w*|flight|air|drag|spin\w*|roll\w*|bounc\w*|uncertain\w*"
    r"|error\w*|gap|differ\w*|textbook|experiment|video|camera|frame\w*|ruler|distance|far|short\w*|long\w*|physics"
    r"|force\w*|motion|arrow\w*|launch\w*|edge|ramp|trial\w*|wrong)\b",
    re.I,
)
DERIVED_ROW = "landing_x"  # where it lands follows from the inputs, so the cause lies in those


def _biggest_gap(comp: CompareResponse) -> BuddyStep:
    """The picture for an answer that came without one."""
    off = sorted((r for r in comp.rows if r.verdict != "agrees"), key=lambda r: -abs(r.z))
    if off:
        return BuddyStep(say="Here's where your measurement and the prediction differ the most.", action="row", target=off[0].id)
    return BuddyStep(say="Here's your ball's path, next to the predicted one.", action="ghost")


def _cause_for(row_id: str, comp: CompareResponse) -> str | None:
    """A cause RealSim's own list ties to this row, in a form that can be spoken."""
    causes = candidate_causes(comp)
    tied = [c for c in causes if row_id in c["evidence"]]
    if row_id == DERIVED_ROW:
        rows = {r.id for r in comp.rows}
        tied = [c for c in causes if c["evidence"] != [DERIVED_ROW] and rows.intersection(c["evidence"])] or tied
    return re.sub(r"\s*\([^)]*\)", "", tied[0]["cause"]) if tied else None


def finish_script(
    steps: list[BuddyStep], comp: CompareResponse, guards: list[str], question: str
) -> tuple[list[BuddyStep], list[str]]:
    """The rules no prompt can be trusted to keep, applied to a checked script.

    A question with nothing to do with the experiment isn't answered. An answer
    with no picture gets one. And showing a gap without saying what might cause it
    isn't an answer: a cause from RealSim's own list is added, hedged.
    """
    drew_nothing = bool(steps) and all(s.action in ("say", "clear") for s in steps)
    if drew_nothing and not ABOUT_THE_EXPERIMENT.search(question):
        return [BuddyStep(say=ONLY_THIS_EXPERIMENT, action="say")], [*guards, "That wasn't about this experiment, so RealSim didn't answer it."]
    if drew_nothing:
        steps = [_biggest_gap(comp), *steps]
        guards = [*guards, "RealSim added a picture to go with the answer."]
    differing = {r.id for r in comp.rows if r.verdict != "agrees"}
    shown = [s.target for s in steps if s.action == "row" and s.target in differing]
    if shown and not any(HEDGE.search(s.say) for s in steps):
        cause = _cause_for(shown[0], comp)
        if cause:
            steps = [*steps, BuddyStep(say=f"One thing that may explain it: {cause}.", action="say")]
            guards = [*guards, "RealSim added a possible cause from its own list."]
    return steps[:MAX_STEPS], guards
