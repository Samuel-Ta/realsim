"""RealSim Buddy: explanations made of speech and drawing, on the student's own video.

A script is a list of steps, each something to say and something to draw from a
fixed set of actions. The frontend draws every action from the measurement, so
a script can only choose and order correct pictures, never invent one.

tour() builds a walk-through in code: instant, and independent of any AI.
check_script() applies Buddy's rules to a script an LLM wrote.
"""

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
        steps.append(BuddyStep(say=f"Here's the biggest gap: the measured value is {how} than predicted{pct}. That's what to investigate.", action="row", target=r.id))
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
