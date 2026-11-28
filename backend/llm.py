"""The only module that talks to an LLM provider.

parse_problem() turns a plain-English problem into a ProblemSpec. It extracts
stated values and units; it never computes or converts anything.

investigate() and answer_question() explain the gap between prediction and
measurement using only the comparison's evidence. Each cause must cite
evidence ids; causes that cite none are dropped, and numbers that are not in
the evidence are flagged.

Providers (REALSIM_LLM_PROVIDER):
  ollama    - free, local model served by Ollama (default)
  anthropic - Claude via the Anthropic API (needs ANTHROPIC_API_KEY)
  none      - AI switched off (e.g. a free hosted demo): parameters are entered
              by hand and RealSim's own candidate causes are shown
"""

import json
import os
import re
from pathlib import Path
from dataclasses import dataclass, field
from typing import Literal, TypeVar

import anthropic
import httpx
from dotenv import load_dotenv
from pydantic import BaseModel, ValidationError, create_model

from buddy import check_script, finish_script
from comparison import candidate_causes, direct_evidence_ids
from schemas import (
    QA,
    Answer,
    AnswerResult,
    BuddyScript,
    BuddyStep,
    CompareResponse,
    Investigation,
    InvestigationDraft,
    InvestigationResult,
    ProblemSpec,
)
from units import (
    find_quantities,
    to_si_acceleration,
    to_si_angle,
    to_si_force,
    to_si_force_per_length,
    to_si_length,
    to_si_mass,
    to_si_speed,
    to_si_time,
)

load_dotenv(Path(__file__).parent / ".env")

DEFAULT_PROVIDER = "ollama"
DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434"
DEFAULT_OLLAMA_MODEL = "qwen2.5:3b"
DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5"
DEFAULT_EFFORT = "low"

PARSER_SYSTEM_PROMPT = """\
You read introductory physics problems for RealSim, a teaching app that \
compares textbook predictions with real experiments. Your only job is to \
extract what the problem states into the given schema. Deterministic code \
does every calculation afterwards, so:

- Copy numbers and units exactly as written. Do not convert units, round, or \
compute anything (not even an intermediate value such as a speed from a ramp).
- If a quantity is not stated, set it to null and name it in `missing`. \
Never guess a value. Leave `g` null unless the problem gives a number for it.
- `table_height` is the vertical height of the table, bench or desk. A \
horizontal distance (for example where the object lands) is never a height, \
and has no field in the schema.
- `motion`: "rolling_ball" only if the text says the object rolls; "sliding" \
only if it says the object slides or the surface is frictionless; otherwise \
"unspecified" (for example "moves", "comes down", "drives", "is pushed").
- `scenario`: "ramp_launch" whenever the object goes down a ramp or incline \
before leaving the table.
- `asked_for`: every quantity the question asks for. "how far" or "where does \
it land" -> range; "how long" or "time in the air" -> time_of_flight; "speed \
when it hits" -> impact_speed; "angle" -> impact_angle.
- `assumptions`: idealisations the problem states or clearly implies (e.g. \
"air resistance neglected", "launch is horizontal").
- Supported scenarios: an object leaving a table edge horizontally, optionally \
after a ramp. Anything else (angled launch, pendulum, collisions...) is \
"unsupported"; explain why in `unsupported_reason`.
"""

# Small local models do much better with the field meanings spelled out and a
# worked example. The JSON shape itself is enforced by Ollama's `format`.
OLLAMA_FIELD_GUIDE = """
Fields:
- scenario: "horizontal_launch" | "ramp_launch" | "unsupported"
- motion: "rolling_ball" | "sliding" | "unspecified"
- table_height: height of the table edge above the floor, {"value", "unit"} or null
- launch_speed: horizontal speed leaving the table, {"value", "unit"} or null. \
Null when the speed only comes from a ramp.
- ramp_height: vertical drop of the ramp, {"value", "unit"} or null
- g: gravitational acceleration if a number is stated, else null
- asked_for: any of "time_of_flight", "range", "impact_speed", "impact_angle", "trajectory"
- assumptions, missing: lists of short strings
- unsupported_reason: string or null
Length units: m, cm, mm, ft, in. Speed units: m/s, cm/s, km/h, ft/s, mph. \
Acceleration units: m/s^2, ft/s^2.
"""

# Worked examples for the local model. Deliberately unlike the cases in
# eval_parser.py, so a good score there means the model generalises.
EXAMPLES = [
    (
        "A wooden block slides down a frictionless incline that drops 20 cm, then "
        "leaves a 1.2 m high bench horizontally. Find its speed just before it hits the floor.",
        ProblemSpec(
            scenario="ramp_launch",
            motion="sliding",
            table_height={"value": 1.2, "unit": "m"},
            launch_speed=None,
            ramp_height={"value": 20, "unit": "cm"},
            g=None,
            asked_for=["impact_speed"],
            assumptions=["air resistance neglected", "no friction on the incline"],
            missing=[],
            unsupported_reason=None,
        ),
    ),
    (
        "On the Moon, where g = 1.62 m/s^2, a cart is pushed off a 40 cm high crate "
        "at 2 m/s. How long is it in the air?",
        ProblemSpec(
            scenario="horizontal_launch",
            motion="unspecified",
            table_height={"value": 40, "unit": "cm"},
            launch_speed={"value": 2, "unit": "m/s"},
            ramp_height=None,
            g={"value": 1.62, "unit": "m/s^2"},
            asked_for=["time_of_flight"],
            assumptions=["launch is horizontal"],
            missing=[],
            unsupported_reason=None,
        ),
    ),
]


T = TypeVar("T", bound=BaseModel)


class LLMError(Exception):
    """The LLM could not produce a usable answer."""


class LLMNotConfigured(LLMError):
    """The provider is not set up (no key, server not running, model missing)."""


def provider() -> str:
    return os.getenv("REALSIM_LLM_PROVIDER", DEFAULT_PROVIDER).strip().lower()


def status() -> str | None:
    """None if the problem reader is ready, otherwise a message for the student."""
    if provider() == "anthropic":
        if os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"):
            return None
        return "No ANTHROPIC_API_KEY set; enter the parameters by hand."
    if provider() == "ollama":
        return _ollama_status()
    if provider() == "none":
        return "The AI is switched off on this server. Enter the parameters by hand."
    return f"Unknown REALSIM_LLM_PROVIDER {provider()!r}; use 'ollama', 'anthropic' or 'none'."


def is_configured() -> bool:
    return status() is None


def parse_problem(text: str) -> ProblemSpec:
    if provider() == "anthropic":
        spec = _parse_with_anthropic(text)
    elif provider() == "ollama":
        spec = _parse_with_ollama(text)
    else:
        raise LLMNotConfigured(status() or "Unknown provider.")
    return drop_ungrounded_values(spec, text)


# field -> (dimension, SI converter, label used when reporting it missing)
_QUANTITY_FIELDS = {
    "table_height": ("length", to_si_length, "table height"),
    "launch_speed": ("speed", to_si_speed, "launch speed"),
    "ramp_height": ("length", to_si_length, "ramp height"),
    "g": ("acceleration", to_si_acceleration, None),
}


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= 1e-6 * max(1.0, abs(b))


def drop_ungrounded_values(spec: ProblemSpec, text: str) -> ProblemSpec:
    """Remove any value that is not actually written in the problem.

    Every quantity must match, after conversion to SI, a number-with-unit found
    in the text by code (so "10 cm" may come back as 0.1 m, but not as 10 m),
    or a bare number in the text given in exactly that value. Anything else was
    invented: the field is cleared and, except for g (which falls back to 9.81
    as a labelled assumption), listed as missing.
    """
    quantities, bare = find_quantities(text)
    updates: dict = {}
    missing = list(spec.missing)
    for field, (dimension, to_si, label) in _QUANTITY_FIELDS.items():
        q = getattr(spec, field)
        if q is None:
            continue
        si = to_si(q)
        grounded = any(d == dimension and _close(si, v) for d, v in quantities) or any(
            _close(q.value, n) for n in bare
        )
        if not grounded:
            updates[field] = None
            if label and label not in missing:
                missing.append(label)
    if not updates:
        return spec
    return spec.model_copy(update={**updates, "missing": missing})





# --- Problem reader for every family (two stages) -----------------------------

READER_CLASSIFY_PROMPT = """\
You sort physics questions for RealSim, a teaching app with a physics engine. \
Pick ONE: a 3D simulation if one matches the physical situation (prefer these), \
otherwise the topic ("topic:...") whose equations the problem needs, or \
"unsupported" if it isn't a physics question RealSim can work out. Judge by the \
situation, not by the wording. Give a one-sentence reason. Also say whether the question is "conceptual" (asks why \
or whether something happens, with no values to work with) or "numerical" (gives \
values and asks for a result), and, if it tests a common belief, state that belief \
in a few words (e.g. "heavier objects fall faster"), or "" if none.
"""

READER_EXTRACT_PROMPT = """\
You read a physics problem for RealSim, a teaching app. Deterministic code does \
every calculation afterwards. Your only job is to copy what the problem states \
into the schema:
- Copy numbers and units exactly as written. Never convert, round or compute.
- If something isn't stated, leave it null. Never guess a value.
"""


@dataclass
class ProblemRead:
    family: str  # a family name, or "unsupported"
    reason: str
    spec: BaseModel | None = None
    dropped: list[str] = field(default_factory=list)  # values the model gave that aren't in the text
    question_type: str = "numerical"  # "conceptual" or "numerical"
    belief: str = ""  # the common belief the question tests, in the model's words ("" if none)
    topic: str | None = None  # a curriculum chapter id, when the formula engine solves it


def _family_choice_model(names: list[str]) -> type[BaseModel]:
    return create_model(
        "FamilyChoice",
        family=(Literal[tuple([*names, "unsupported"])], ...),
        reason=(str, ...),
        question_type=(Literal["conceptual", "numerical"], "numerical"),
        belief=(str, ""),
    )


def question_type(text: str, said: str) -> str:
    """A question with no numbers in it can't be numerical, whatever the model said."""
    return "conceptual" if not re.search(r"\d", text) else said


def _choice(family: str, reason: str, qtype: str = "numerical", belief: str = "") -> dict:
    return {"role": "assistant", "content": json.dumps({"family": family, "reason": reason, "question_type": qtype, "belief": belief})}


def _topics() -> dict[str, tuple[str, list]]:
    """Curriculum chapters the formula engine can solve: id -> (description, formulas)."""
    from curriculum.model import load
    from formulas.library import in_section

    out = {}
    for b in load():
        for c in b.chapters:
            fs = in_section(c.id)
            if fs:
                out[c.id] = (f"{b.title} / {c.title}: " + "; ".join(s.title for s in c.sections), fs)
    return out


def read_problem(text: str) -> ProblemRead:
    """Stage 1: a simulation family or a curriculum topic. Stage 2: its values. Every number is then checked against the text."""
    from families import registry  # here, to keep llm importable on its own

    families = registry.FAMILIES
    topics = _topics()
    listing = "Simulations:\n" + "\n".join(f"- {f.name}: {f.description}" for f in families.values())
    listing += "\nTopics (worked out with equations):\n" + "\n".join(f"- topic:{tid}: {desc}" for tid, (desc, _) in topics.items())
    choice_model = _family_choice_model([*families, *(f"topic:{t}" for t in topics)])
    examples = [
        message
        for f in families.values()
        for problem, _ in f.reader_examples[:1]
        for message in ({"role": "user", "content": problem}, _choice(f.name, f"It is a {f.title.lower()} problem.", question_type(problem, "numerical")))
    ]
    examples += [
        message
        for f in families.values()
        if f.reader_concept
        for message in (
            {"role": "user", "content": f.reader_concept[0]},
            _choice(f.name, f"It asks about {f.title.lower()}.", "conceptual", f.reader_concept[1]),
        )
    ]
    examples += [
        {"role": "user", "content": "A capacitor of 10 microfarads is charged to 5 V. How much energy does it store?"},
        _choice("topic:electrostatics.capacitors", "It is about the energy stored in a capacitor."),
        {"role": "user", "content": "Write me a poem about the autumn leaves."},
        _choice("unsupported", "It isn't a physics question."),
    ]
    choice = _structured(READER_CLASSIFY_PROMPT + listing, "", [*examples, {"role": "user", "content": text}], choice_model, "problem reader")
    qtype, belief = question_type(text, choice.question_type), choice.belief.strip()[:120]
    if choice.family == "unsupported":
        return ProblemRead("unsupported", choice.reason, question_type=qtype, belief=belief)
    if choice.family.startswith("topic:"):
        tid = choice.family.split(":", 1)[1]
        return ProblemRead("topic", choice.reason, None, [], qtype, belief, tid)
    fam = families[choice.family]
    worked = [
        message
        for problem, spec in fam.reader_examples
        for message in ({"role": "user", "content": problem}, {"role": "assistant", "content": spec.model_dump_json()})
    ]
    spec = _structured(READER_EXTRACT_PROMPT + fam.reader_guide, "", [*worked, {"role": "user", "content": text}], fam.spec, "problem reader")
    spec, dropped = ground_spec(spec, text)
    if fam.reader_check:
        spec, cleared = fam.reader_check(spec, text)
        dropped = sorted({*dropped, *cleared})
    return ProblemRead(fam.name, choice.reason, spec, dropped, qtype, belief)


_NUM = re.compile(r"(\d+(?:[.,]\d+)*)\s*(?:[x×*·]\s*10\s*\^?\s*\(?\s*([-−+]?\d+)\s*\)?|[eE]([-+]?\d+))?")


def numbers_in(text: str) -> list[float]:
    """Every number written in the text, including 3.2 × 10^-19, 6.6e-34 and 1,000 forms."""
    out = []
    for m in _NUM.finditer(text.replace("\u2212", "-")):
        raw = m.group(1)
        # a comma is a thousands separator (1,000) or a decimal comma (2,5): accept both readings
        readings = {float(raw.replace(",", ""))}
        if raw.count(",") == 1 and "." not in raw:
            readings.add(float(raw.replace(",", ".")))
        exp = m.group(2) or m.group(3)
        for base in readings:
            out.append(base * 10 ** int(exp.replace("\u2212", "-")) if exp else base)
            if exp:
                out.append(base)
    # a minus sign written before a number ("-9.81", "−5 °C")
    out += [-x for x in list(out)]
    return out


# quantity class name -> (dimension, converter to SI)
_DIMENSIONS = {
    "LengthQ": ("length", to_si_length),
    "SpeedQ": ("speed", to_si_speed),
    "MassQ": ("mass", to_si_mass),
    "ForceQ": ("force", to_si_force),
    "AngleQ": ("angle", to_si_angle),
    "ForcePerLengthQ": ("force_per_length", to_si_force_per_length),
    "TimeQ": ("time", to_si_time),
}


def ground_spec(spec: BaseModel, text: str) -> tuple[BaseModel, list[str]]:
    """Clear every value the problem doesn't actually state; return the names cleared.

    A {value, unit} quantity must match, after conversion, a number-with-unit of the
    same dimension found in the text, or a bare number in the text with exactly that
    value. A plain number (such as a friction coefficient) must appear in the text.
    """
    quantities, bare = find_quantities(text)
    numbers = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", text)]
    updates: dict = {}
    for name, value in spec:
        if value is None:
            continue
        kind = type(value).__name__
        if kind in _DIMENSIONS:
            dimension, to_si = _DIMENSIONS[kind]
            si = to_si(value)
            ok = any(d == dimension and _close(si, v) for d, v in quantities) or any(_close(value.value, n) for n in bare)
        elif isinstance(value, float) and not isinstance(value, bool):
            ok = any(_close(value, n) for n in numbers)
        else:
            continue
        if not ok:
            updates[name] = None
    return (spec.model_copy(update=updates) if updates else spec), sorted(updates)



# --- Luna (the tutor) in the 3D lab: a question answered with a lesson -----------------------

LESSON_SYSTEM_PROMPT = """You are Dr. Toby, the physics tutor in RealSim, a 3D physics lab. \nBe warm, curious and clear. Code solved the problem; the solution is JSON: \
inputs and results (with ids and values), the regime (what happens and why), the forces, contacts, worked steps \
and events. Answer the student's question as a short lesson: at most 6 steps, each one short spoken sentence plus \
one thing to show, so the picture matches the words:
- focus: look at something (target: "body" or a force id)
- grow_force: draw a force (target: a force id)
- decompose: split a force along the slope (target: a force id, usually "W")
- highlight_contact: light up the contact (target: a contact id)
- play_motion: play the motion (only if has_motion)
- show_equation: show a worked step (target: a step id)
- show_answer: show a result (target: a result id)
- say: nothing new to show
Rules: use only this solution. Quote numbers only as they appear in it. Speak as if to a friend: no symbols lists, \
say "newtons" and "metres per second squared". Only talk about this problem's physics; for anything else, say in one \
step that you can only help with this problem. Answer as JSON: {"steps": [{"say", "action", "target"}]}."""

LESSON_EXAMPLE = (
    "Why does it slide?",
    {"steps": [
        {"say": "Let's look at the block and the forces on it.", "action": "focus", "target": "body"},
        {"say": "Gravity pulls it straight down.", "action": "grow_force", "target": "W"},
        {"say": "Part of that pull points along the slope, and part pushes into it.", "action": "decompose", "target": "W"},
        {"say": "Friction at the contact is all that can hold it back.", "action": "highlight_contact", "target": "contact"},
        {"say": "Here is the check: the pull along the slope against the most friction can give.", "action": "show_equation", "target": "friction"},
    ]},
)

LESSON_MAX_TOKENS = 500
LESSON_TIMEOUT_S = 120.0


def lesson_answer(scene, question: str, history: list[QA]):
    """The AI's lesson script for a question about a solved scene (validated and guarded by teaching.ask)."""
    from teaching.ask import AskScript, evidence

    messages = [
        {"role": "user", "content": json.dumps({"solution": evidence(scene)}, ensure_ascii=False)},
        {"role": "assistant", "content": "I have the solution. What would you like to know?"},
        {"role": "user", "content": LESSON_EXAMPLE[0]},
        {"role": "assistant", "content": json.dumps(LESSON_EXAMPLE[1])},
    ]
    for qa in history:
        messages += [{"role": "user", "content": qa.question}, {"role": "assistant", "content": qa.answer}]
    messages.append({"role": "user", "content": question})
    return _structured(LESSON_SYSTEM_PROMPT, "", messages, AskScript, "Buddy", max_tokens=LESSON_MAX_TOKENS, timeout_s=LESSON_TIMEOUT_S)


# --- Investigator -------------------------------------------------------------

_INVESTIGATOR_RULES = """\
You are the investigator in RealSim, a teaching app. A student predicted a \
ball's flight off a table with the textbook model, then filmed the real \
experiment. Deterministic code measured the motion and compared it with the \
prediction. You receive that evidence as JSON:
- comparisons: predicted vs measured values, with the measured 1-sigma \
uncertainty and z (the difference in units of the uncertainty). |z| < 2 \
agrees; 2 to 3 is marginal; above 3 differs.
- checks: automatic checks of the measurement. "flag" means a problem was \
found in the data: never describe a flagged check as fine or consistent.
- limitations: known limitations of the set-up and idealisations of the model.
- candidate_causes: causes the evidence can support, with the ids that \
support them; "direct" strength means a disagreeing comparison or a flagged \
check points at it.

Rules:
- Use only this evidence. Quote numbers only as they appear in it; do not \
compute new values or bring in outside data.
- Never state a cause as fact. Say "may", "could", "is consistent with". The \
evidence shows differences, not their causes.
- Every cause must cite the ids of the comparisons, checks or limitations it \
rests on, written exactly as given. Do not list a cause that no id supports.
- "likely" only for a cause with direct evidence; "possible" when the \
evidence only allows it; "unlikely" when the evidence argues against it.
- If a comparison agrees (|z| < 2), say so plainly. Do not invent a cause \
for a difference that is within the uncertainty.
- A comparison whose prediction uses measured inputs tests the model itself, \
apart from the stated inputs.
- If the data cannot support a firm conclusion (one trial, wide \
uncertainty), say so.
- Write for a high-school student: short, plain sentences.
"""

INVESTIGATOR_SYSTEM_PROMPT = (
    _INVESTIGATOR_RULES
    + """
Explain the gap between theory and measurement. Focus on the largest \
disagreements (the comparisons come sorted by |z|; `in_words` gives the \
direction). Rank the possible causes, most plausible first, at most 4, \
choosing from candidate_causes (or, rarely, a limitation). Cite the \
candidate's evidence ids. Suggest the single most useful next trial, one that would tell \
the top causes apart. Put what the data cannot tell in `caveat`.
"""
)

ASK_SYSTEM_PROMPT = (
    _INVESTIGATOR_RULES
    + """
Answer the student's follow-up question about this experiment, under the \
same rules, in at most 120 words. If the evidence cannot answer it, say so \
and say which measurement would. List the ids you used in `evidence`. \
Politely decline questions that are not about this experiment or its physics.
"""
)

OLLAMA_INVESTIGATION_GUIDE = """
Answer as JSON with: causes (list of {title, \
likelihood: "likely"|"possible"|"unlikely", explanation, evidence: [ids], \
test}), next_trial, caveat.
"""


MAX_CAUSES = 4
# Checks about how much data there is, not about what happened in the flight.
DATA_SUFFICIENCY_CHECKS = {"trials", "frames"}
ALL_AGREE_SUMMARY = (
    "Every prediction agrees with the measurement within its uncertainty, so at this precision "
    "there is no gap between theory and experiment to explain."
)


def _sig(v: float) -> float:
    return float(f"{v:.4g}")


def _direction(r) -> str:
    if r.verdict == "agrees":
        return "agrees within the uncertainty"
    pct = f" by {abs(100 * r.relative):.1f}%" if r.relative is not None else ""
    return f"measured is {'lower' if r.difference < 0 else 'higher'} than predicted{pct}"


def evidence_for_llm(comp: CompareResponse) -> dict:
    """The comparison, trimmed and rounded to what the investigator needs.

    Biggest disagreements first, each with its direction in words, flagged
    checks first, and the candidate causes worked out by code, so even a small
    model reads the evidence the right way round.
    """
    rows = sorted(comp.rows, key=lambda r: -abs(r.z))
    return {
        "n_trials": comp.n_trials,
        "comparisons": [
            {
                "id": r.id,
                "quantity": r.quantity,
                "unit": r.unit,
                "predicted": _sig(r.predicted),
                "predicted_from": r.predicted_basis,
                "prediction_uses_measured_inputs": r.uses_measured_inputs,
                "measured": _sig(r.measured.value),
                "measured_uncertainty": _sig(r.measured.sigma),
                "difference_percent": _sig(100 * r.relative) if r.relative is not None else None,
                "z": round(r.z, 1),
                "verdict": r.verdict,
                "in_words": _direction(r),
            }
            for r in rows
        ],
        "checks": [c.model_dump() for c in sorted(comp.checks, key=lambda c: c.status != "flag")],
        "candidate_causes": candidate_causes(comp),
        "limitations": [lim.model_dump() for lim in comp.limitations],
    }


def evidence_ids(comp: CompareResponse) -> set[str]:
    return {r.id for r in comp.rows} | {c.id for c in comp.checks} | {lim.id for lim in comp.limitations}


def _cited(raw_ids: list[str], comp: CompareResponse) -> list[str]:
    """Valid evidence ids from what the model cited; a candidate id stands for its evidence."""
    ids = evidence_ids(comp)
    candidates = {c["id"]: c["evidence"] for c in candidate_causes(comp)}
    out: list[str] = []
    for i in map(_norm_id, raw_ids):
        out += candidates.get(i, [i] if i in ids else [])
    return list(dict.fromkeys(out))


def _norm_id(raw: str) -> str:
    s = raw.strip().strip("`'\"").lower().replace(" ", "_")
    return s.split(":", 1)[1] if ":" in s else s


_NUMBER = re.compile(r"(?<![\w.])[-+−]?\d+(?:\.\d+)?")


def _numbers(text: str) -> list[float]:
    return [float(m.replace("−", "-")) for m in _NUMBER.findall(text)]


def _evidence_numbers(evidence: dict) -> list[float]:
    out: list[float] = []

    def walk(v):
        if isinstance(v, bool) or v is None:
            return
        if isinstance(v, (int, float)):
            out.append(float(v))
        elif isinstance(v, str):
            out.extend(_numbers(v))
        elif isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)

    walk(evidence)
    return out


def unsupported_numbers(text: str, allowed: list[float]) -> list[str]:
    """Numbers in the text that don't appear in the evidence.

    Small whole numbers (counts, '2 sigma') are ignored. A number matches if
    it is an evidence value rounded to the decimals written, in the same unit
    or converted m -> cm/mm, or a fraction as a percentage.
    """
    candidates = [abs(a * k) for a in allowed for k in (1, 100, 1000)]
    bad = []
    for raw in _NUMBER.findall(text):
        q = abs(float(raw.replace("−", "-")))
        if q == int(q) and q <= 10:
            continue
        decimals = len(raw.split(".")[1]) if "." in raw else 0
        half_unit = 0.5 * 10**-decimals * (1 + 1e-9)
        if not any(abs(q - a) <= half_unit for a in candidates):
            bad.append(raw.lstrip("+"))
    return bad


def facts_summary(comp: CompareResponse) -> str:
    """What the measurement shows, in words, straight from the comparison rows."""
    flagged = [c.title.lower() for c in comp.checks if c.status == "flag" and c.id not in DATA_SUFFICIENCY_CHECKS]
    flag_note = f" The checks on the measurement flagged: {', '.join(flagged)}." if flagged else ""
    off = sorted((r for r in comp.rows if r.verdict != "agrees"), key=lambda r: -abs(r.z))
    if not off:
        return ALL_AGREE_SUMMARY + flag_note
    parts = []
    for r in off:
        pct = f" by {abs(100 * r.relative):.1f}%" if r.relative is not None else ""
        how = "marginally " if r.verdict == "marginal" else ""
        parts.append(f"{r.quantity}: measured {how}{'lower' if r.difference < 0 else 'higher'} than predicted{pct} ({abs(r.z):.1f}σ).")
    agree = [r.quantity for r in comp.rows if r.verdict == "agrees"]
    tail = f" Agree within the uncertainty: {'; '.join(agree)}." if agree else ""
    return " ".join(parts) + tail + flag_note


def ground_investigation(inv: InvestigationDraft, comp: CompareResponse) -> InvestigationResult:
    """Apply the investigator's rules in code, whatever the model wrote:

    - a cause must cite real evidence ids, or it is removed;
    - 'likely' needs direct evidence (a differing comparison or a flagged check);
    - when every comparison agrees there is no gap to explain: causes that
      don't rest on a flagged measurement check are removed;
    - at most MAX_CAUSES causes;
    - the summary of what was measured is written by code (facts_summary),
      so it can never contradict the comparison table;
    - numbers that are not in the evidence are flagged.
    """
    direct = direct_evidence_ids(comp)
    flagged = {c.id for c in comp.checks if c.status == "flag"} - DATA_SUFFICIENCY_CHECKS
    all_agree = all(r.verdict == "agrees" for r in comp.rows)
    titles = {c["id"]: c["cause"] for c in candidate_causes(comp)} | {lim.id: lim.text for lim in comp.limitations}
    titles |= {c.id: c.title for c in comp.checks}
    kept, dropped, downgraded = [], 0, 0
    for cause in inv.causes:
        cited = _cited(cause.evidence, comp)
        if not cited or (all_agree and not flagged & set(cited)):
            dropped += 1
            continue
        likelihood = cause.likelihood
        if likelihood == "likely" and not direct & set(cited):
            likelihood, downgraded = "possible", downgraded + 1
        title = cause.title
        if _norm_id(title) in titles:  # small models sometimes use an id as the title
            title = titles[_norm_id(title)]
            title = title[0].upper() + title[1:]
        kept.append(cause.model_copy(update={"evidence": cited, "likelihood": likelihood, "title": title}))

    guards = []
    if all_agree and dropped:
        guards.append("Every comparison agrees within its uncertainty, so there is no gap for a cause to explain.")
    if dropped:
        guards.append(f"Removed {dropped} suggested cause(s) that no evidence supports.")
    if downgraded:
        guards.append(f"Lowered {downgraded} cause(s) from 'likely' to 'possible' for lack of direct evidence.")
    if len(kept) > MAX_CAUSES:
        guards.append(f"Kept the {MAX_CAUSES} most plausible of {len(kept)} causes.")
        kept = kept[:MAX_CAUSES]

    inv = Investigation(summary=facts_summary(comp), causes=kept, next_trial=inv.next_trial, caveat=inv.caveat)
    allowed = _evidence_numbers(evidence_for_llm(comp))
    texts = [inv.summary, inv.next_trial, inv.caveat] + [s for c in kept for s in (c.title, c.explanation, c.test)]
    unsupported = list(dict.fromkeys(n for t in texts for n in unsupported_numbers(t, allowed)))
    return InvestigationResult(investigation=inv, dropped_causes=dropped, unsupported_numbers=unsupported, guards=guards)


def investigate(comp: CompareResponse) -> InvestigationResult:
    evidence = json.dumps(evidence_for_llm(comp), ensure_ascii=False)
    messages = [{"role": "user", "content": f"Evidence:\n{evidence}"}]
    inv = _structured(INVESTIGATOR_SYSTEM_PROMPT, OLLAMA_INVESTIGATION_GUIDE, messages, InvestigationDraft, "investigator")
    return ground_investigation(inv, comp)


def answer_question(
    comp: CompareResponse, investigation: Investigation | None, history: list[QA], question: str
) -> AnswerResult:
    context = {"evidence": evidence_for_llm(comp)}
    if investigation is not None:
        context["earlier_investigation"] = investigation.model_dump()
    messages = [{"role": "user", "content": json.dumps(context, ensure_ascii=False)}]
    for qa in history:
        messages += [{"role": "user", "content": qa.question}, {"role": "assistant", "content": qa.answer}]
    messages.append({"role": "user", "content": question})
    guide = '\nAnswer as JSON: {"answer": "...", "evidence": [ids]}.\n'
    ans = _structured(ASK_SYSTEM_PROMPT, guide, messages, Answer, "investigator")
    allowed = _evidence_numbers(context)
    return AnswerResult(
        answer=ans.answer,
        evidence=_cited(ans.evidence, comp),
        unsupported_numbers=unsupported_numbers(ans.answer, allowed),
    )


# A small model can otherwise keep writing steps forever. A cut-off answer isn't valid JSON, so it
# becomes an error, and the student gets the walk-through rather than a frozen screen.
BUDDY_MAX_TOKENS = 500
BUDDY_TIMEOUT_S = 120.0

BUDDY_SYSTEM_PROMPT = (
    """You are Dr. Toby, the physics tutor in RealSim, a teaching app (warm and clear). A student filmed a ball leaving a table; code measured the \
motion and compared it with the textbook prediction. The evidence is JSON: comparisons (predicted vs \
measured, with `in_words`), flagged_checks (problems found in the data) and possible_causes.

Rules: use only this evidence. Quote numbers only as they appear in it. Never state a cause as fact: say "may", "could", "is consistent with". If a comparison agrees, say so; don't invent a cause for it. When asked why something differs, name the most fitting of possible_causes, hedged. You only talk about this experiment and its physics: for anything else, say kindly in one step that you can only help with this experiment, and don't answer it.
"""
    + """
You are speaking to the student while drawing on their video. Answer their question as a short \
script of steps, at most 6. Each step is one short spoken sentence plus one thing to draw, chosen so the \
picture shows what the sentence says:
- play: replay the flight in slow motion
- freeze: stop at a moment (target: launch, top, middle or landing)
- velocity: arrows for the sideways and up-down parts of the velocity
- gravity: the gravity arrow
- ghost: the predicted path, next to the measured one
- row: show a comparison (target: its id, such as v0)
- check: show a measurement check (target: its id, such as launch_angle)
- say: nothing new to draw
- clear: remove the drawings
Speak as if to a friend: no lists, no symbols, say "metres per second". If the question isn't about this \
experiment or its physics, say so kindly in one step. Answer as JSON: {"steps": [{"say", "action", "target"}]}.
"""
)


# A worked example, so the script draws rather than just talks. It quotes no numbers: those must
# come from the evidence, and a small model copies whatever it is shown.
BUDDY_EXAMPLE = (
    "Why does a ball's path curve downwards?",
    BuddyScript(
        steps=[
            BuddyStep(say="Let's stop the ball part way through its flight.", action="freeze", target="middle"),
            BuddyStep(say="These arrows are its velocity. The blue part points sideways and the pink part points down.", action="velocity"),
            BuddyStep(say="Only the pink part is changing, and this green arrow shows why: gravity pulls straight down.", action="gravity"),
            BuddyStep(say="Sideways speed stays steady while downward speed grows, so the path bends more and more.", action="play"),
            BuddyStep(say="The dashed line is the textbook's curve, for comparison with yours.", action="ghost"),
        ]
    ),
)


def buddy_evidence(comp: CompareResponse) -> dict:
    """The evidence, short: Buddy has to answer while the student waits."""
    return {
        "comparisons": [
            {"id": r.id, "quantity": r.quantity, "predicted": _sig(r.predicted), "measured": _sig(r.measured.value), "unit": r.unit, "in_words": _direction(r)}
            for r in sorted(comp.rows, key=lambda r: -abs(r.z))
        ],
        "flagged_checks": [{"id": c.id, "title": c.title, "detail": c.detail} for c in comp.checks if c.status == "flag"],
        "possible_causes": [c["cause"] for c in candidate_causes(comp)],
        "trials": comp.n_trials,
    }


def buddy(comp: CompareResponse, question: str, history: list[QA]) -> tuple[list[BuddyStep], list[str]]:
    """A script answering the student's question, after RealSim's checks: (steps, what was changed)."""
    context = {"evidence": buddy_evidence(comp)}
    messages = [
        {"role": "user", "content": json.dumps(context, ensure_ascii=False)},
        {"role": "assistant", "content": "I have the evidence. What would you like to know?"},
        {"role": "user", "content": BUDDY_EXAMPLE[0]},
        {"role": "assistant", "content": BUDDY_EXAMPLE[1].model_dump_json()},
    ]
    for qa in history:
        messages += [{"role": "user", "content": qa.question}, {"role": "assistant", "content": qa.answer}]
    messages.append({"role": "user", "content": question})
    script = _structured(BUDDY_SYSTEM_PROMPT, "", messages, BuddyScript, "buddy", max_tokens=BUDDY_MAX_TOKENS, timeout_s=BUDDY_TIMEOUT_S)
    steps, guards = check_script(script.steps, comp)
    # A number that isn't in the evidence must not be spoken as if it were measured.
    allowed = _evidence_numbers(context)
    safe = [s for s in steps if not unsupported_numbers(s.say, allowed)]
    if len(safe) < len(steps):
        guards.append(f"Removed {len(steps) - len(safe)} step(s) quoting numbers that aren't in your measurement.")
    return finish_script(safe, comp, guards, question)


def _structured(
    system: str, ollama_guide: str, messages: list[dict], schema: type[T], role: str, max_tokens: int | None = None, timeout_s: float | None = None
) -> T:
    if provider() == "anthropic":
        return _anthropic_structured(system, messages, schema, role)
    if provider() == "ollama":
        return _ollama_structured(system + ollama_guide, messages, schema, role, max_tokens, timeout_s)
    raise LLMNotConfigured(status() or "Unknown provider.")


# --- Ollama (local) ---------------------------------------------------------


def _ollama_url() -> str:
    return os.getenv("OLLAMA_URL", DEFAULT_OLLAMA_URL).rstrip("/")


def _ollama_model() -> str:
    return os.getenv("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL)


def _ollama_status() -> str | None:
    try:
        r = httpx.get(f"{_ollama_url()}/api/tags", timeout=2.0)
        r.raise_for_status()
    except httpx.HTTPError:
        return "The local model (Ollama) isn't running. Start Ollama, or enter the parameters by hand."
    model = _ollama_model()
    names = {m.get("name") for m in r.json().get("models", [])}
    if model not in names and f"{model}:latest" not in names:
        return f"The local model isn't downloaded yet. Run: ollama pull {model}"
    return None


def _parse_with_ollama(text: str) -> ProblemSpec:
    examples = [
        message
        for problem, answer in EXAMPLES
        for message in (
            {"role": "user", "content": problem},
            {"role": "assistant", "content": answer.model_dump_json()},
        )
    ]
    messages = [*examples, {"role": "user", "content": text}]
    return _ollama_structured(PARSER_SYSTEM_PROMPT + OLLAMA_FIELD_GUIDE, messages, ProblemSpec, "problem reader")


def _ollama_structured(
    system: str, messages: list[dict], schema: type[T], role: str, max_tokens: int | None = None, timeout_s: float | None = None
) -> T:
    model = _ollama_model()
    options: dict = {"temperature": 0}
    if max_tokens:
        options["num_predict"] = max_tokens
    payload = {
        "model": model,
        "messages": [{"role": "system", "content": system}, *messages],
        "format": schema.model_json_schema(),
        "stream": False,
        "options": options,
        "keep_alive": "30m",  # keep the model in memory between requests
    }
    try:
        r = httpx.post(f"{_ollama_url()}/api/chat", json=payload, timeout=timeout_s or 240.0)
    except httpx.ConnectError as e:
        raise LLMNotConfigured(f"The local {role} (Ollama) isn't running. Start Ollama and try again.") from e
    except httpx.TimeoutException as e:
        raise LLMError(f"The local {role} took too long to answer; try again.") from e
    except httpx.HTTPError as e:
        raise LLMError(f"Could not talk to the local {role}.") from e

    if r.status_code == 404:
        raise LLMNotConfigured(f"The local model isn't downloaded yet. Run: ollama pull {model}")
    if r.status_code != 200:
        raise LLMError(f"The local {role} failed (HTTP {r.status_code}).")

    try:
        content = r.json()["message"]["content"]
        return schema.model_validate_json(content)
    except (KeyError, TypeError, json.JSONDecodeError, ValidationError) as e:
        raise LLMError(f"The local {role} gave an answer RealSim couldn't use; try again.") from e


# --- Anthropic (Claude) -----------------------------------------------------

_client: anthropic.Anthropic | None = None


def _get_client() -> anthropic.Anthropic:
    global _client
    if reason := status():
        raise LLMNotConfigured(reason)
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def _parse_with_anthropic(text: str) -> ProblemSpec:
    return _anthropic_structured(PARSER_SYSTEM_PROMPT, [{"role": "user", "content": text}], ProblemSpec, "problem reader")


def _anthropic_structured(system: str, messages: list[dict], schema: type[T], role: str) -> T:
    client = _get_client()
    try:
        response = client.messages.parse(
            model=os.getenv("REALSIM_MODEL", DEFAULT_ANTHROPIC_MODEL),
            max_tokens=16000,
            system=system,
            messages=messages,
            output_format=schema,
            output_config={"effort": os.getenv("REALSIM_EFFORT", DEFAULT_EFFORT)},
        )
    except anthropic.AuthenticationError as e:
        raise LLMNotConfigured("The API key was rejected; check ANTHROPIC_API_KEY.") from e
    except anthropic.RateLimitError as e:
        raise LLMError(f"The {role} is busy (rate limited); try again shortly.") from e
    except anthropic.APIStatusError as e:
        raise LLMError(f"The {role} failed (HTTP {e.status_code}).") from e
    except anthropic.APIConnectionError as e:
        raise LLMError(f"Could not reach the {role}; check the network.") from e

    if response.stop_reason == "refusal":
        raise LLMError(f"The {role} declined this request.")
    if response.stop_reason == "max_tokens":
        raise LLMError(f"The {role} ran out of space; try again.")
    if response.parsed_output is None:
        raise LLMError(f"The {role} returned no structured result.")
    return response.parsed_output
