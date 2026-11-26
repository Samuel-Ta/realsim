"""The film builder: a question no ready-made film answers, turned into a new 3D film.

Template "worlds" (same experiment, different worlds): "Why is my weight different on other planets?",
"How high could I jump on the Moon?", "Would a pendulum clock work on Mars?" ...

- Code reads the question: which experiment (weigh, drop, swing, jump) and which worlds. When the question names
  worlds but not the experiment, the AI may choose the experiment from the four (and only those); without an AI,
  weighing is the default.
- The worlds engine computes every number, from NASA's data, and checks itself.
- Code writes the narration from fixed sentence templates filled with the engine's numbers. The AI writes no line
  of the film, so no number in it can come from the AI.
The frontend turns each shot's `kind` into a camera move over the same scene.
"""

from __future__ import annotations

import math
import re
from typing import Literal

from pydantic import BaseModel, Field

import llm
from engines import worlds as W

Experiment = Literal["weight", "fall", "pendulum", "jump"]

NAMES = {
    "mercury": ["mercury"],
    "venus": ["venus"],
    "earth": ["earth"],
    "moon": ["moon", "lunar"],
    "mars": ["mars", "martian"],
    "jupiter": ["jupiter"],
    "saturn": ["saturn"],
    "uranus": ["uranus"],
    "neptune": ["neptune"],
    "pluto": ["pluto"],
}
GROUPS = {
    "gas giant": ["jupiter", "saturn", "uranus", "neptune"],
    "giant planet": ["jupiter", "saturn", "uranus", "neptune"],
    "rocky": ["mercury", "venus", "mars", "moon"],
    "dwarf": ["pluto", "moon"],
    "small": ["moon", "pluto", "mercury"],
}
EXPERIMENTS: dict[str, list[str]] = {
    "jump": ["jump", "jumps", "jumping", "leap", "leaps", "hop", "hops", "bounce", "bounces", "bouncing"],
    "pendulum": ["pendulum", "pendulums", "swing", "swings", "clock", "clocks", "tick"],
    "fall": ["fall", "falls", "falling", "fell", "drop", "drops", "dropped", "land", "lands", "hits"],
    "weight": ["weight", "weigh", "weighs", "weighed", "heavier", "lighter", "heavy", "light", "scale", "scales", "mass", "kilograms", "kg"],
}
DEFAULT_FILL = ["moon", "mars", "jupiter", "venus", "saturn", "pluto", "mercury", "neptune", "uranus"]
# a world as a place: "on Mars", "at different planets", "to the Moon", "other worlds"
PLACE = re.compile(
    r"\b(on|at|to|in|from)\s+(the\s+|a\s+|an\s+|another\s+|other\s+|different\s+|each\s+|every\s+|all\s+the\s+)?"
    r"(other\s+|different\s+)?(planets?|worlds?|moons?|mercury|venus|earth|mars|jupiter|saturn|uranus|neptune|pluto|gas giants?)\b"
    r"|\b(other|different|another)\s+(planets?|worlds?)\b",
    re.I,
)
ORBITS = re.compile(r"\b(orbit|orbits|orbiting|satellite|satellites|around the|circle|circles|tide|tides|spin|spins|rotate)\b", re.I)


class BuildRequest(BaseModel):
    question: str = Field(min_length=3, max_length=300)


class BuiltShot(BaseModel):
    say: str
    kind: Literal["wide", "world", "globe", "globes", "run"]
    world: int | None = None  # 0–3, for "world" and "globe"
    toby: bool = False


class BuiltFilm(BaseModel):
    template: Literal["worlds"] = "worlds"
    title: str
    params: dict
    shots: list[BuiltShot]
    answer: str
    readouts: list[dict]
    checks_passed: int
    checks_total: int
    source: Literal["keywords", "ai"]
    notes: list[str]


class NoTemplate(Exception):
    """No film template fits the question."""


class ExperimentChoice(BaseModel):
    experiment: Experiment


CHOOSE = """A student asked a physics question about other worlds. Choose the ONE experiment that best answers it:
- "weight": weigh the same block on each world
- "fall": drop the same ball from the same height on each world
- "pendulum": swing the same pendulum on each world
- "jump": make the same jump on each world
Reply with JSON only: {"experiment": "..."}"""


def _words(q: str) -> list[str]:
    return re.findall(r"[a-z]+", q.lower())


def read(question: str) -> tuple[Experiment | None, list[str]] | None:
    """(experiment or None, worlds named) when the question is about doing something on other worlds, else None."""
    q = question.lower()
    if not PLACE.search(q) or ORBITS.search(q):
        return None
    words = _words(q)
    named: list[str] = []
    for w in words:
        for key, aliases in NAMES.items():
            if w in aliases and key not in named:
                named.append(key)
    for phrase, keys in GROUPS.items():
        if phrase in q:
            named += [k for k in keys if k not in named]
    exp: Experiment | None = None
    for e, kws in EXPERIMENTS.items():  # in priority order: "how high could I jump" is a jump, not a weight
        if any(w in kws for w in words):
            exp = e  # type: ignore[assignment]
            break
    if exp is None and "gravity" not in words and "gravitational" not in words and "pull" not in words:
        return (None, named)
    return (exp or "weight", named)


def four(named: list[str]) -> list[str]:
    """Earth first (to compare with), then the worlds the student named, then well-known ones."""
    out = ["earth"] + [k for k in named if k != "earth"]
    for k in DEFAULT_FILL:
        if len(out) >= 4:
            break
        if k not in out:
            out.append(k)
    return out[:4]


# ---------- saying numbers ----------
ORD = {2: "half", 3: "a third", 4: "a quarter", 5: "a fifth", 6: "a sixth", 7: "a seventh", 8: "an eighth", 9: "a ninth", 10: "a tenth"}


def num(v: float) -> str:
    if v >= 100:
        return f"{v:.0f}"
    if v >= 10:
        return f"{v:.0f}"
    if v >= 1:
        return f"{v:.1f}".rstrip("0").rstrip(".")
    return f"{v:.2f}".rstrip("0").rstrip(".")


def times(r: float) -> str:
    """How r compares with 1, in words a student says: '2.5 times', 'about a sixth of', 'about 38 percent of'."""
    if 0.9 <= r <= 1.1:
        return "almost the same as"
    if r > 1:
        return f"{r:.1f}".rstrip("0").rstrip(".") + " times"
    inv = 1 / r
    n = round(inv)
    if n in ORD and abs(inv - n) / inv < 0.06:
        return f"about {ORD[n]} of" if n > 2 else "about half"
    if r < 0.02:
        return f"only {r * 100:.1f} percent of"
    return f"about {r * 100:.0f} percent of"


def length(m: float) -> str:
    if m < 1:
        return f"{m * 100:.0f} centimetres"
    return f"{num(m)} metres" if num(m) != "1" else "1 metre"


def cap(s: str) -> str:
    return s[0].upper() + s[1:]


def _title(question: str) -> str:
    q = re.sub(r"\s+", " ", question).strip().strip('"')
    q = cap(q)
    return q if q.endswith("?") else q + "?"


def as_hard(r: float) -> str:
    """'2.5 times as hard', 'about a sixth as hard', 'almost as hard'."""
    if 0.9 <= r <= 1.1:
        return "almost exactly as hard as Earth" if 0.97 <= r <= 1.03 else ("a little harder than Earth" if r > 1 else "almost as hard as Earth")
    return times(r).replace(" of", "") + " as hard"


def reason(k: str, ge: float) -> str:
    """Why this world pulls as it does: its mass and its size, against Earth's (numbers from NASA's data)."""
    name = cap(W.WORLDS[k]["name"])
    m = W.mass_kg(k) / W.mass_kg("earth")
    r = W.WORLDS[k]["r_eq"] / W.WORLDS["earth"]["r_eq"]
    g = W.surface_g(k) / ge
    if m > 1:
        wide = f"{num(r)} times wider" if r > 1.1 else "about the same size"
        return f"{name} has {num(m)} times Earth's mass. But it's also {wide}, and the pull gets weaker the farther you are from the centre. So in the end it pulls {as_hard(g)}."
    return f"{name} has {times(m)} Earth's mass. Being smaller puts you closer to its centre, but not enough to make up for it. So it pulls {as_hard(g)}."


def secs(v: float) -> str:
    t = f"{v:.2g}" if v < 10 else f"{v:.0f}"
    return "1 second" if t == "1" else f"{t} seconds"


def script(exp: Experiment, keys: list[str], p: W.WorldsParams, fig) -> tuple[list[BuiltShot], str]:
    rd = {r.id: r.value for r in fig.readouts}
    g = [rd[f"g{i}"] for i in range(1, 5)]
    val = [rd[f"r{i}"] for i in range(1, 5)]
    names = [W.WORLDS[k]["name"] for k in keys]
    ge = g[0]  # Earth is always first
    # the world to explain: the one whose pull is most unlike Earth's
    far = max(range(1, 4), key=lambda i: abs(math.log(g[i] / ge)))
    weakest = min(range(4), key=lambda i: g[i])
    strongest = max(range(4), key=lambda i: g[i])
    S = BuiltShot
    shots: list[BuiltShot] = []
    if exp == "weight":
        shots.append(S(say="Same block, same spring balance, on four different worlds.", kind="wide", toby=True))
        shots.append(S(say="Hang the block on each one, and watch the springs stretch.", kind="run"))
        shots.append(S(say=f"On Earth, the block pulls down with {num(val[0])} newtons. That pull is its weight.", kind="world", world=0))
        for i in sorted(range(1, 4), key=lambda i: val[i]):
            shots.append(S(say=f"On {names[i]}, {num(val[i])} newtons. That's {times(val[i] / val[0])} its weight on Earth.", kind="world", world=i))
        shots.append(S(say=f"But the block never changed. It's {num(p.mass)} kilograms of stuff on every world. That's its mass.", kind="wide", toby=True))
        shots.append(S(say="Weight is how hard a world pulls on that mass, and every world pulls with a different strength.", kind="globes"))
        shots.append(S(say="A world pulls harder when it has more mass, and weaker the farther you are from its centre.", kind="globes"))
        shots.append(S(say=reason(keys[far], ge), kind="globe", world=far))
        shots.append(S(say="So your mass is the same everywhere. Your weight depends on the world you're standing on.", kind="wide", toby=True))
        shots.append(S(say="Open the lab, and weigh it on any world you like.", kind="wide", toby=True))
        answer = "Your mass is the same everywhere. Weight is how hard the world you're on pulls on it, and that depends on the world's mass and size."
    elif exp == "fall":
        order = sorted(range(4), key=lambda i: val[i])
        shots.append(S(say=f"Same ball, dropped from {length(p.height)}, on four different worlds.", kind="wide", toby=True))
        shots.append(S(say="Let go of all four at once.", kind="run"))
        for n, i in enumerate(order):
            if n == 0:
                say = f"On {names[i]}, it lands first, after {secs(val[i])}."
            elif n == 3:
                say = f"On {names[i]}, it takes {secs(val[i])}, the slowest of all."
            else:
                say = f"On {names[i]}, {secs(val[i])}."
            shots.append(S(say=cap(say), kind="world", world=i))
        shots.append(S(say="The ball and the height never changed. Only the pull of each world did.", kind="wide", toby=True))
        f, s_ = order[0], order[3]
        shots.append(S(say=f"A stronger pull speeds the ball up faster. On {names[f]} it hits the ground at {num(rd[f'v{f + 1}'])} metres per second. On {names[s_]}, at just {num(rd[f'v{s_ + 1}'])}.", kind="world", world=f))
        shots.append(S(say="A world pulls harder when it has more mass, and weaker the farther you are from its centre.", kind="globes"))
        shots.append(S(say=reason(keys[far], ge), kind="globe", world=far))
        shots.append(S(say="Heavy or light, everything falls the same way on one world. What changes the fall is the world.", kind="wide", toby=True))
        shots.append(S(say="Open the lab, and drop it on any world you like.", kind="wide", toby=True))
        answer = "Each world pulls with a different strength. A stronger pull speeds a falling ball up faster, so it lands sooner."
    elif exp == "pendulum":
        order = sorted(range(4), key=lambda i: val[i])
        shots.append(S(say=f"Same pendulum, {length(p.length)} long, on four different worlds.", kind="wide", toby=True))
        shots.append(S(say="Pull each one aside, and let go.", kind="run"))
        for n, i in enumerate(order):
            if n == 0:
                say = f"On {names[i]}, one swing there and back takes {secs(val[i])}."
            elif n == 3:
                say = f"On {names[i]}, {secs(val[i])}, the slowest of all."
            else:
                say = f"On {names[i]}, {secs(val[i])}."
            shots.append(S(say=cap(say), kind="world", world=i))
        shots.append(S(say="The pendulum never changed. What pulls the bob back down is the world's gravity.", kind="wide", toby=True))
        shots.append(S(say="A weaker pull brings the bob back more gently, so every swing takes longer.", kind="world", world=weakest))
        shots.append(S(say=reason(keys[far], ge), kind="globe", world=far))
        clock = f"A pendulum clock from Earth would run slow on {names[weakest]}" + (f", and fast on {names[strongest]}." if g[strongest] > ge * 1.05 else ".")
        shots.append(S(say=clock, kind="wide", toby=True))
        shots.append(S(say="Open the lab, and swing it on any world you like.", kind="wide", toby=True))
        answer = "A pendulum swings because gravity pulls it back down. A weaker pull brings it back more gently, so each swing takes longer."
    else:
        order = sorted(range(4), key=lambda i: val[i])
        air = [rd[f"a{i}"] for i in range(1, 5)]
        shots.append(S(say="Same jump, same push off the ground, on four different worlds.", kind="wide", toby=True))
        shots.append(S(say="Everyone jumps at once.", kind="run"))
        for n, i in enumerate(order):
            if n == 3:
                say = f"On {names[i]}, {length(val[i])}! And you stay in the air for {secs(air[i])}."
            else:
                say = f"On {names[i]}, {length(val[i])}."
            shots.append(S(say=cap(say), kind="world", world=i))
        shots.append(S(say="The legs push just as hard everywhere. Only the pull back down is different.", kind="wide", toby=True))
        shots.append(S(say="A weaker pull slows you down more gently on the way up, so you rise higher, and stay up longer.", kind="world", world=weakest))
        shots.append(S(say=reason(keys[far], ge), kind="globe", world=far))
        shots.append(S(say=f"On {names[weakest]}, the same jump goes {num(val[weakest] / val[0])} times higher than on Earth.", kind="wide", toby=True))
        shots.append(S(say="Open the lab, and jump on any world you like.", kind="wide", toby=True))
        answer = "Your legs give the same push everywhere. A weaker pull slows you down more gently, so you go higher and stay up longer."
    return shots, answer


def build(req: BuildRequest) -> BuiltFilm:
    found = read(req.question)
    if found is None:
        raise NoTemplate("No film template fits that question.")
    exp, named = found
    source: Literal["keywords", "ai"] = "keywords"
    notes: list[str] = []
    if exp is None:
        exp = "weight"
        if llm.is_configured():
            try:
                pick = llm._structured(CHOOSE, "", [{"role": "user", "content": req.question.strip()}], ExperimentChoice, "tutor", max_tokens=40, timeout_s=45)
                exp, source = pick.experiment, "ai"
            except llm.LLMError:
                notes.append("The AI didn't answer, so the film weighs a block.")
    keys = four(named)
    params = W.WorldsParams(experiment=exp, w1=keys[0], w2=keys[1], w3=keys[2], w4=keys[3])
    fig = W.solve_worlds(params)
    if not all(c.ok for c in fig.checks):
        raise NoTemplate("The physics engine's checks failed, so no film was made.")
    shots, answer = script(exp, keys, params, fig)
    return BuiltFilm(
        title=_title(req.question),
        params=params.model_dump(),
        shots=shots,
        answer=answer,
        readouts=[r.model_dump() for r in fig.readouts],
        checks_passed=sum(c.ok for c in fig.checks),
        checks_total=len(fig.checks),
        source=source,
        notes=notes,
    )
