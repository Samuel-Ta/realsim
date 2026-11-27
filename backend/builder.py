"""The film builder: a question no ready-made film answers, turned into a new 3D film.

Template "worlds" (same experiment, different worlds): "Why is my weight different on other planets?",
"How high could I jump on the Moon?", "Would a pendulum clock work on Mars?" ...
Template "whatif" (change one thing): "What happens to a pendulum if the string is longer?", "What if you heat the
gas?", "Does a faster bullet make the block swing higher?" ... One of RealSim's labs, run for three setups that differ in
one thing, shown one after another in the lab's own 3D scene.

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
    kind: Literal["wide", "world", "globe", "globes", "run", "variant", "close"]
    world: int | None = None  # 0–3, for "world" and "globe"
    variant: int | None = None  # which setup, for "variant" and "close"
    toby: bool = False


class Variant(BaseModel):
    params: dict
    readouts: list[dict]


class BuiltFilm(BaseModel):
    template: Literal["worlds", "whatif"] = "worlds"
    engine: str = "worlds"
    title: str
    params: dict  # the setup the lab opens with
    shots: list[BuiltShot]
    answer: str
    readouts: list[dict]
    variants: list[Variant] = []  # "whatif": each setup the film shows, with the engine's numbers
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


def length_adj(m: float) -> str:
    """'a 25 centimetre string', 'a 4 metre string'."""
    return f"{m * 100:.0f} centimetre" if m < 1 else f"{num(m)} metre"


def xtimes(r: float) -> str:
    """'twice', '4.7 times'."""
    return "twice" if abs(r - 2) < 0.06 else f"{num(r)} times"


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
        what = read_whatif(req.question)
        if what is None:
            raise NoTemplate("No film template fits that question.")
        return build_whatif(req, *what)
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


# ================= template "whatif": change one thing in one of the labs =================

CHANGE = re.compile(
    r"\bwhat (if|happens|would)\b|\bif (i|you|we|it|the)\b|\bwhen (i|you|we)\b|\bhow does .* (change|depend|affect)|"
    r"\b(longer|shorter|heavier|lighter|hotter|colder|warmer|cooler|faster|slower|closer|nearer|farther|further|bigger|smaller|"
    r"higher|lower|more|fewer|less|double|doubled|triple|half|halve|increase|increased|decrease|decreased|change|changes|"
    r"changed|matter|matters|depend|depends|affect|affects|heat|heated|heating|cool|cooled)\b",
    re.I,
)
LABS: dict[str, list[str]] = {
    "pendulum": ["pendulum", "pendulums", "swing", "swings", "bob"],
    "atwood": ["pulley", "pulleys", "atwood"],
    "gas": ["gas", "gases", "balloon", "balloons", "piston", "molecules", "molecule"],
    "orbits": ["orbit", "orbits", "satellite", "satellites", "cannon", "cannonball"],
    "optics": ["lens", "lenses", "candle", "magnifying", "magnifier"],
    "ballistic": ["bullet", "bullets", "ballistic"],
    "waves": ["guitar", "violin", "note", "notes", "pitch", "harmonic", "harmonics", "overtone", "overtones", "loops"],
}


class Knob(BaseModel):
    """One thing a student can change in a lab, the setups the film compares, and how Dr. Toby talks about them."""

    id: str
    words: list[str]
    param: str
    values: list[float]
    base: dict = {}
    intro: str
    why: str
    answer: str
    outro: str


def _r(v: dict, k: str) -> float:
    return float(v[k])


KNOBS: dict[str, list[Knob]] = {
    "pendulum": [
        Knob(id="length", words=["longer", "shorter", "length", "long", "short", "string", "rope"], param="length", values=[0.25, 1.0, 4.0],
             intro="Same pendulum, three different strings. Watch how long each swing takes.",
             why="A longer string gives the bob a longer path, but gravity pulls it along no harder. So every swing takes longer.",
             answer="A longer string gives the bob farther to travel with the same pull of gravity, so each swing takes longer. The weight of the bob makes no difference.",
             outro="Open the lab, and try any length you like."),
        Knob(id="amplitude", words=["amplitude", "angle", "higher", "wider", "bigger", "further", "pull", "pulled", "release", "start"], param="amplitude_deg", values=[10, 45, 90],
             intro="Same pendulum, pulled back three different amounts.",
             why="A bigger swing has farther to go, but it starts on a steeper slope, where gravity pulls harder. The two almost cancel, which is why a pendulum keeps good time.",
             answer="A bigger swing has farther to go but gets a stronger pull, so the time hardly changes. Only very big swings take noticeably longer.",
             outro="Open the lab, and try any swing you like."),
    ],
    "atwood": [
        Knob(id="m2", words=["heavier", "heavy", "weight", "weights", "mass", "masses", "bigger", "lighter", "difference"], param="m2", values=[4.5, 6.0, 10.0], base={"m1": 4.0},
             intro="A 4 kilogram weight on one side. On the other, three different weights.",
             why="Only the difference in weight pulls, but it has to move both weights. The bigger the difference, the faster they go.",
             answer="Only the difference between the two weights pulls, and it has to speed up both of them. So a bigger difference means a faster fall, but always gentler than a free drop.",
             outro="Open the lab, and try any weights you like."),
    ],
    "gas": [
        Knob(id="temperature", words=["hot", "hotter", "heat", "heated", "heating", "warm", "warmer", "cold", "colder", "cool", "cooled", "temperature", "freeze", "freezer", "fridge"], param="temperature", values=[0.5, 1.0, 2.0],
             intro="Same gas, same box. Now change the temperature.",
             why="Heat makes the molecules move faster. Faster molecules hit the walls more often, and harder, so the gas pushes harder.",
             answer="Heating a gas makes its molecules move faster, so they hit the walls more often and harder. The gas pushes harder, or, if it can, it takes up more room.",
             outro="Open the lab, and set any temperature you like."),
        Knob(id="particles", words=["more", "fewer", "less", "molecules", "particles", "add", "pump", "squeeze"], param="particles", values=[20, 40, 80],
             intro="Same box, same temperature. Now change how much gas is inside.",
             why="Every molecule adds its own hits on the walls. Twice the molecules, about twice the hits, so about twice the push.",
             answer="More molecules in the same box means more hits on the walls every second, so the gas pushes harder.",
             outro="Open the lab, and put in as much gas as you like."),
    ],
    "orbits": [
        Knob(id="speed", words=["faster", "slower", "speed", "fast", "slow", "fire", "launch", "harder"], param="speed_fraction", values=[0.9, 1.0, 1.3],
             intro="Same cannon, same height. Fire it at three different speeds.",
             why="It's always falling towards the Earth. Go faster, and it overshoots more each time round, so its path stretches into a long oval.",
             answer="A satellite is always falling, while the ground curves away beneath it. At just the right speed the path is a circle; faster, it stretches into an oval, and fast enough, it never comes back.",
             outro="Open the lab, and fire it at any speed you like."),
    ],
    "optics": [
        Knob(id="distance", words=["closer", "nearer", "farther", "further", "distance", "move", "moved", "away", "near", "far"], param="object_distance", values=[0.6, 0.3, 0.15], base={"element": "converging_lens", "focal_length": 0.1},
             intro="One lens, one candle. Watch the picture as the candle comes closer.",
             why="From a nearer candle, the rays arrive spreading out more. The lens needs a longer distance to bring them back together, and they meet in a bigger picture.",
             answer="As the object comes closer to the lens, its picture gets bigger and forms farther away. Closer than the focal point, no picture forms at all: you see a bigger, upright one through the lens, like a magnifying glass.",
             outro="Open the lab, and move the candle anywhere you like."),
    ],
    "ballistic": [
        Knob(id="speed", words=["faster", "slower", "speed", "fast", "slow", "harder"], param="v_bullet", values=[150, 300, 600],
             intro="Same block, same ball. Fire it at three different speeds.",
             why="The ball shares its momentum with the block. Twice as fast means the block moves twice as fast, and it swings four times as high.",
             answer="A faster ball carries more momentum into the block, so the block moves off faster and swings higher: twice the speed, four times the height.",
             outro="Open the lab, and fire it at any speed you like."),
        Knob(id="block", words=["heavier", "lighter", "block", "heavy", "mass", "bigger", "wood"], param="m_block", values=[1.0, 2.0, 4.0],
             intro="Same ball, same speed. Now try three different blocks.",
             why="The ball's momentum is shared with the block. A heavier block ends up moving more slowly, so it swings lower.",
             answer="The same momentum shared with a heavier block gives it a slower start, so it swings lower.",
             outro="Open the lab, and try any block you like."),
    ],
    "waves": [
        Knob(id="harmonic", words=["higher", "pitch", "note", "notes", "harmonic", "harmonics", "loops", "overtone", "overtones"], param="harmonic", values=[1, 2, 3],
             intro="Same string, same pull. Now make it ring with one, two and three loops.",
             why="More loops means shorter waves. Waves on the same string all travel at the same speed, so shorter waves arrive more often: a higher note.",
             answer="More loops on the same string means shorter waves arriving more often, so the note is higher.",
             outro="Open the lab, and try any number of loops you like."),
    ],
}


def read_whatif(question: str) -> tuple[str, Knob | None] | None:
    """(lab, the thing that changes, if the question says) when the question asks what changes in one of the labs."""
    q = question.lower()
    if not CHANGE.search(q):
        return None
    words = _words(q)
    scores = {lab: sum(w in kws for w in words) for lab, kws in LABS.items()}
    lab = max(scores, key=lambda k: scores[k])
    if scores[lab] == 0:
        return None
    knobs = KNOBS[lab]
    hits = [(sum(w in k.words for w in words), i) for i, k in enumerate(knobs)]
    best = max(hits)
    return (lab, knobs[best[1]] if best[0] > 0 else None)


class KnobChoice(BaseModel):
    knob: str


def _say(lab: str, knob: Knob, vs: list[dict]) -> tuple[list[str], str]:
    """One line per setup, and a line comparing them, from the engine's numbers."""
    lines: list[str] = []
    if lab == "pendulum" and knob.id == "length":
        T = [_r(v, "period_exact") for v in vs]
        L = knob.values
        lines = [f"With a {length_adj(L[i])} string, one swing there and back takes {secs(T[i])}." for i in range(3)]
        cmp = f"The longest string is {num(L[2] / L[0])} times longer than the shortest, but each swing takes only {num(T[2] / T[0])} times as long."
    elif lab == "pendulum":
        T = [_r(v, "period_exact") for v in vs]
        a = knob.values
        lines = [f"Let go from {a[i]:g} degrees, and one swing takes {secs(T[i])}." for i in range(3)]
        cmp = f"From {a[0]:g} to {a[2]:g} degrees, the swing takes only {(T[2] / T[0] - 1) * 100:.0f} percent longer."
    elif lab == "atwood":
        A = [_r(v, "a") for v in vs]
        lines = [f"With {m:g} kilograms against 4, it speeds up by {num(A[i])} metres per second, every second." for i, m in enumerate(knob.values)]
        cmp = f"The biggest difference makes it speed up {num(A[2] / A[0])} times faster than the smallest."
    elif lab == "gas" and knob.id == "temperature":
        P = [_r(v, "pressure_measured") for v in vs]
        t = knob.values
        lines = [
            "Cool it down. The molecules slow, and push on the walls gently.",
            f"Now {xtimes(t[1] / t[0])} the temperature, and they push {xtimes(P[1] / P[0])} as hard.",
            f"{cap(xtimes(t[2] / t[0]))} the temperature: {xtimes(P[2] / P[0])} the push we started with.",
        ]
        cmp = f"{cap(xtimes(t[2] / t[0]))} the temperature, {xtimes(P[2] / P[0])} the push, counted from the molecules' own hits on the walls."
    elif lab == "gas":
        P = [_r(v, "pressure_measured") for v in vs]
        n = [int(x) for x in knob.values]
        lines = [f"{n[0]} molecules, bouncing around the box.", f"{n[1]} molecules: they push {xtimes(P[1] / P[0])} as hard.", f"{n[2]} molecules: {xtimes(P[2] / P[0])} the push."]
        rn, rp = n[2] / n[0], P[2] / P[0]
        cmp = f"{cap(xtimes(rn))} the molecules, {xtimes(rp)} the push, counted from their hits on the walls."
        if rp > rn * 1.08:
            cmp += " A little more, because the molecules themselves take up room."
    elif lab == "orbits":
        out = []
        for i, v in enumerate(vs):
            e, T = _r(v, "eccentricity"), _r(v, "period_measured") / 3600
            shape = "a circle" if e < 0.02 else ("a slightly squashed circle" if e < 0.25 else "a long oval")
            speed = ["A little too slow", "Just the right speed", "Faster"][i]
            out.append(f"{speed}: it falls round in {shape}, once every {num(T)} hours.")
        lines = out
        cmp = f"The fastest shot goes round on an oval {num(_r(vs[2], 'semi_major_axis') / _r(vs[1], 'semi_major_axis'))} times as big, and takes {num(_r(vs[2], 'period_measured') / _r(vs[1], 'period_measured'))} times as long."
    elif lab == "optics":
        out = []
        for i, v in enumerate(vs):
            m, vi = abs(_r(v, "magnification")), _r(v, "image_distance")
            size = f"{times(m)} the size" if m < 0.9 else ("the same size" if m <= 1.1 else f"{num(m)} times bigger")
            out.append(f"{cap(length(knob.values[i]))} away, the picture is {size}, upside down, {length(vi)} behind the lens.")
        lines = [s_.replace("about ", "") for s_ in out]
        cmp = "The closer the candle comes, the bigger the picture, and the farther behind the lens it forms."
    elif lab == "ballistic" and knob.id == "speed":
        H = [_r(v, "h") for v in vs]
        lines = [f"At {sp:g} metres per second, the block swings up {length(H[i])}." for i, sp in enumerate(knob.values)]
        cmp = f"{cap(num(knob.values[2] / knob.values[0]))} times the speed, {num(H[2] / H[0])} times the height."
    elif lab == "ballistic":
        H = [_r(v, "h") for v in vs]
        lines = [f"A {mb:g} kilogram block swings up {length(H[i])}." for i, mb in enumerate(knob.values)]
        cmp = f"A block {num(knob.values[2] / knob.values[0])} times heavier swings only {times(H[2] / H[0])} as high.".replace("about ", "")
    else:
        F = [_r(v, "frequency") for v in vs]
        lines = ["One loop: the string rings at " + f"{num(F[0])} hertz.", f"Two loops: {num(F[1])} hertz, an octave higher.", f"Three loops: {num(F[2])} hertz."]
        cmp = f"Three loops, three times the frequency: {num(F[2] / F[0])} times as many waves every second."
    return lines, cmp


def build_whatif(req: BuildRequest, lab: str, knob: Knob | None) -> BuiltFilm:
    from engines.registry import ENGINES

    source: Literal["keywords", "ai"] = "keywords"
    notes: list[str] = []
    knobs = KNOBS[lab]
    if knob is None:
        knob = knobs[0]
        if len(knobs) > 1 and llm.is_configured():
            sysmsg = f"A student asked a question about the {lab} lab. Which ONE thing should the film change? Choose from: " + ", ".join(k.id for k in knobs) + '. Reply with JSON only: {"knob": "..."}'
            try:
                pick = llm._structured(sysmsg, "", [{"role": "user", "content": req.question.strip()}], KnobChoice, "tutor", max_tokens=30, timeout_s=45)
                chosen = next((k for k in knobs if k.id == pick.knob), None)
                if chosen:
                    knob, source = chosen, "ai"
                else:
                    notes.append("The AI picked something the lab can't change, so the film uses the lab's first setting.")
            except llm.LLMError:
                notes.append("The AI didn't answer, so the film uses the lab's first setting.")
    eng = ENGINES[lab]
    variants: list[Variant] = []
    n_checks = 0
    for val in knob.values:
        params = {**eng.params().model_dump(), **knob.base, knob.param: val}
        fig = eng.run(params)
        if not all(c.ok for c in fig.checks):
            raise NoTemplate("The physics engine's checks failed, so no film was made.")
        n_checks += len(fig.checks)
        variants.append(Variant(params=params, readouts=[r.model_dump() for r in fig.readouts]))
    vs = [{r["id"]: r["value"] for r in v.readouts} for v in variants]
    lines, cmp = _say(lab, knob, vs)
    S = BuiltShot
    shots = [S(say=knob.intro, kind="wide", toby=True)]
    shots += [S(say=line, kind="variant", variant=i) for i, line in enumerate(lines)]
    shots += [S(say=cmp, kind="wide", toby=True), S(say=knob.why, kind="close", variant=len(lines) - 1), S(say=knob.outro, kind="wide", toby=True)]
    return BuiltFilm(
        template="whatif",
        engine=lab,
        title=_title(req.question),
        params=variants[-1].params,
        shots=shots,
        answer=knob.answer,
        readouts=variants[-1].readouts,
        variants=variants,
        checks_passed=n_checks,
        checks_total=n_checks,
        source=source,
        notes=notes,
    )
