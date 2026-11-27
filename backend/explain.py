"""Explainers for any question: the student asks "why …", Dr. Toby answers with one of RealSim's explainer films,
cut and re-narrated for that question.

The AI only chooses and words; code decides what is allowed:
- the film must be one of RealSim's own (each shot's picture is fixed, drawn by code from its scene);
- shots are chosen by index, in story order, never the opening or the closing one (those carry the
  question and the answer);
- every line is short, plain and has no numbers in it: RealSim's numbers come only from the physics engine;
- anything that breaks a rule is replaced by the film's own line, and the student is told.
Without an AI, the film is picked by its keywords and plays as written, with the question on screen.
"""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field

import llm

MAX_WORDS = 22
MIN_SHOTS, MAX_SHOTS = 3, 9
SHORTLIST = 3

# words a student might use for each film's experiment (the film's own title and lines count too)
KEYWORDS: dict[str, list[str]] = {
    "pendulum": ["pendulum", "swing", "swings", "period", "clock", "clocks", "string", "bob", "oscillate", "oscillation", "tick"],
    "lens": ["lens", "lenses", "image", "upside", "focus", "focal", "light", "eye", "eyes", "camera", "magnify", "magnifying", "refraction", "bend", "bends", "glasses"],
    "bulb": ["bulb", "circuit", "current", "electric", "electricity", "switch", "battery", "wire", "wires", "electron", "electrons", "instantly", "lights"],
    "gas": ["gas", "gases", "balloon", "pressure", "temperature", "heat", "hot", "cold", "freezer", "piston", "molecule", "molecules", "air", "shrink", "expand"],
    "string": ["string", "guitar", "note", "notes", "wave", "waves", "vibrate", "vibrates", "pitch", "harmonic", "sound", "violin", "music"],
    "field": ["charge", "charges", "field", "fields", "attract", "attracts", "repel", "repels", "static", "electric", "positive", "negative"],
    "orbit": ["orbit", "orbits", "satellite", "satellites", "moon", "planet", "planets", "space", "falling", "around", "earth", "astronaut"],
    "projectile": ["drop", "dropped", "fired", "thrown", "throw", "projectile", "sideways", "lands", "land", "horizontal", "bullet", "first"],
    "feather": ["feather", "coin", "vacuum", "fall", "falls", "faster", "heavier", "heavy", "lighter", "light", "resistance", "hammer", "moon"],
    "pulley": ["pulley", "pulleys", "atwood", "weights", "weight", "rope", "tension", "masses", "lift"],
    "ballistic": ["bullet", "block", "ballistic", "momentum", "speed", "collision", "swing", "wood"],
    "ramp": ["ramp", "slope", "incline", "friction", "slide", "slides", "sliding", "block", "tilt", "angle", "grip", "rough"],
}
STOP = set("a an the is are was were do does did why how what when which who it its it's of to in on at for and or but if so as be by with from that this these those i you we they he she my your our their me can could would should will about into than then there here not no yes".split())
# words in almost any question: on their own they say nothing about which experiment answers it
GENERIC = set(
    "work works working worked happen happens happened make makes made thing things get gets got use used uses way ways "
    "really actually explain tell show know mean means call called keep keeps stay stays go goes going come comes look looks "
    "see seen something anything everything people time times kind sort lot".split()
)
# a match must be at least this strong (one of a film's own keywords counts 2) before a film is cut for the question
MIN_SCORE = 2.0


class Film(BaseModel):
    id: str
    title: str
    lines: list[str]


class ExplainRequest(BaseModel):
    question: str = Field(min_length=3, max_length=300)
    films: list[Film] = Field(min_length=1)


class Line(BaseModel):
    shot: int
    say: str


class ExplainDraft(BaseModel):
    """What the AI writes."""

    film: str
    intro: str
    lines: list[Line]
    outro: str


class ExplainResponse(BaseModel):
    film: str
    title: str
    intro: str
    lines: list[Line]
    outro: str
    source: Literal["ai", "keywords"]
    notes: list[str]


class NotSure(Exception):
    """No film fits the question."""


SYSTEM = """You are Dr. Toby, the physics tutor of RealSim. A student asked a question. You have a few short narrated
explainer films. Each film is a list of shots; each shot's picture is fixed, and its line says what the picture shows.

Choose the ONE film that answers the question. If none of the films really answers it (the question is about
something the films don't show: a balloon film does not explain a microwave oven, a lens film does not explain a TV),
reply with film "none" and leave the other fields empty: RealSim will then make a new film for the question. Otherwise choose the shots whose pictures help answer it (by their
index, in increasing order, between 3 and 8 of them, never index 0 and never the last shot) and rewrite each chosen
shot's line so the film speaks to the student's question.

Rules for every line you write:
- one or two short sentences, under 20 words, in plain words a 14-year-old understands;
- it must still describe what that shot's picture shows (keep the meaning of its original line);
- no numbers, no digits, no formulas, no units;
- never add physics that the film does not show; never mention shots, films or pictures.

intro: one sentence, under 18 words, in which Dr. Toby repeats the student's question in his own words.
outro: one or two sentences, under 24 words, that answer the question directly, then invite the student to try it in the lab.
Reply with JSON only."""


def _words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z']+", text.lower()) if w not in STOP and w not in GENERIC and len(w) > 2]


def rank(question: str, films: list[Film]) -> list[tuple[float, Film]]:
    q = set(_words(question))
    out = []
    for f in films:
        own = set(_words(f.title + " " + " ".join(f.lines)))
        kw = set(KEYWORDS.get(f.id, []))
        score = 2.0 * len(q & kw) + len(q & own) + 1.5 * len(q & set(_words(f.title)))
        out.append((score, f))
    return sorted(out, key=lambda x: -x[0])


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip().strip('"').strip()


def _ok(text: str, limit: int = MAX_WORDS) -> str | None:
    """A line that obeys the rules, or None."""
    t = _clean(text)
    if not t or re.search(r"\d", t) or len(t.split()) > limit or re.search(r"https?://|[{}<>]", t):
        return None
    return t if t[-1] in ".?!" else t + "."


def _title(question: str) -> str:
    q = _clean(question)
    q = q[0].upper() + q[1:] if q else q
    if len(q) > 90:
        q = q[:87].rsplit(" ", 1)[0] + "…"
    return q if q.endswith(("?", "…")) else q + "?"


def keywords_plan(req: ExplainRequest, note: str | None = None) -> ExplainResponse:
    score, film = rank(req.question, req.films)[0]
    if score < MIN_SCORE:
        raise NotSure("There’s no film for that one yet.")
    n = len(film.lines)
    return ExplainResponse(
        film=film.id,
        title=_title(req.question),
        intro=film.lines[0],
        lines=[Line(shot=i, say=film.lines[i]) for i in range(1, n - 1)],
        outro=film.lines[-1],
        source="keywords",
        notes=[note] if note else [],
    )


def check(draft: ExplainDraft, req: ExplainRequest) -> ExplainResponse:
    """Apply the rules to what the AI wrote; every change is reported."""
    films = {f.id: f for f in req.films}
    if draft.film.strip().lower() == "none":
        raise NotSure("There’s no film for that one yet.")
    if draft.film not in films:
        return keywords_plan(req, "The AI picked a film RealSim doesn't have, so the film was chosen by its keywords.")
    film = films[draft.film]
    n = len(film.lines)
    notes: list[str] = []
    seen: set[int] = set()
    lines: list[Line] = []
    last = 0
    for ln in draft.lines:
        if not (0 < ln.shot < n - 1) or ln.shot in seen or ln.shot <= last:
            notes.append("Skipped a scene the AI listed out of order or that doesn't exist.")
            continue
        seen.add(ln.shot)
        last = ln.shot
        say = _ok(ln.say)
        if say is None:
            say = film.lines[ln.shot]
            notes.append("Kept a scene's original line: the AI's version was too long or quoted a number.")
        lines.append(Line(shot=ln.shot, say=say))
    if len(lines) > MAX_SHOTS:
        lines = lines[:MAX_SHOTS]
    if len(lines) < MIN_SHOTS:
        lines = [Line(shot=i, say=film.lines[i]) for i in range(1, n - 1)]
        notes.append("The AI chose too few scenes, so the whole explainer plays.")
    intro = _ok(draft.intro, 20) or film.lines[0]
    outro = _ok(draft.outro, 28) or film.lines[-1]
    return ExplainResponse(film=film.id, title=_title(req.question), intro=intro, lines=lines, outro=outro, source="ai", notes=sorted(set(notes)))


def plan(req: ExplainRequest) -> ExplainResponse:
    """The explainer for this question: written by the AI and checked, or chosen by keywords."""
    ranked = rank(req.question, req.films)
    if ranked[0][0] < MIN_SCORE:
        # nothing in the question really matches a film: decline rather than let the AI force-fit one
        raise NotSure("There’s no film for that one yet.")
    import os as _os

    if not llm.is_configured() and not _os.getenv("GEMINI_API_KEY", "").strip():
        return keywords_plan(req)
    # the small local model does best with a short list: the films whose words match the question
    shortlist = [f for s, f in ranked[:SHORTLIST] if s >= MIN_SCORE]
    films = [{"id": f.id, "title": f.title, "shots": [{"index": i, "line": t} for i, t in enumerate(f.lines)]} for f in shortlist]
    import json

    messages = [{"role": "user", "content": json.dumps({"question": _clean(req.question), "films": films}, ensure_ascii=False)}]
    # Gemini (free tier), when its key is set, chooses faster and better than the small local model
    import os

    if os.getenv("GEMINI_API_KEY", "").strip():
        import director

        shape = '\nReply with JSON only, in this shape: {"film": "id or none", "intro": "...", "lines": [{"shot": 1, "say": "..."}], "outro": "..."}'
        try:
            draft = ExplainDraft.model_validate(director.gemini_json(SYSTEM + shape, messages[0]["content"]))
            return check(draft, ExplainRequest(question=req.question, films=shortlist))
        except NotSure:
            raise
        except Exception:  # noqa: BLE001 - Gemini busy or a malformed reply: the local model decides instead
            pass
    if not llm.is_configured():
        return keywords_plan(req)
    try:
        draft = llm._structured(SYSTEM, "", messages, ExplainDraft, "tutor", max_tokens=700, timeout_s=90)
    except llm.LLMError:
        return keywords_plan(req, "The AI didn't answer, so the film was chosen by its keywords.")
    return check(draft, ExplainRequest(question=req.question, films=shortlist))


# ---------- when no film fits: Dr. Toby answers in words, and points to the closest experiment ----------

UNITS = re.compile(
    r"\b(metres?|meters?|centimetres?|centimeters?|millimetres?|kilometres?|kilometers?|km|cm|mm|seconds?|secs?|minutes?|hours?|"
    r"kilograms?|grams?|kg|newtons?|joules?|watts?|volts?|amps?|amperes?|ohms?|hertz|hz|kelvin|degrees?|percent|mph|kph)\b",
    re.I,
)
MAX_ANSWER_WORDS = 80


class AnswerRequest(BaseModel):
    question: str = Field(min_length=3, max_length=300)
    films: list[Film] = Field(min_length=1)


class AnswerDraft(BaseModel):
    """What the AI writes."""

    answer: str
    closest: str
    on_topic: bool


class WordAnswer(BaseModel):
    title: str
    answer: str
    film: str | None  # the closest film (whose lab the student can try), if any
    on_topic: bool
    source: Literal["ai", "none"]


ANSWER_SYSTEM = """You are Dr. Toby, the physics tutor of RealSim, a friendly cat scientist. A student asked a "why" or
"how" question that none of your films covers. Answer it in plain words a 14-year-old understands: two to four short
sentences, under 70 words, explaining why or how, with an everyday picture if it helps.

Rules:
- no numbers, no digits, no formulas, no units, no measurements of any kind;
- say only what is well established; if it is not settled, say so simply;
- never mention films, videos, lists or what you can or can't find: just answer the question (the app shows the closest
  experiment itself);
- questions about how anything in the physical world works (technology, nature, everyday objects such as TVs, phones or
  rainbows) are on topic. Only if the question is not about science at all, say kindly that you answer science questions,
  and set on_topic to false.

closest: the id of the film in the list whose experiment is most related to the question (for a TV: the bulb, which shows
electricity making light), or "none".
Reply with JSON only."""

NO_AI = (
    "There's no film for that one yet, and the AI is offline, so I can't answer it right now. "
    "Try one of the films below."
)
NO_ANSWER = "I couldn't answer that just now. Try asking it another way, or pick a film below."


def plain(text: str) -> str:
    """Keep only sentences with no numbers or units, at most MAX_ANSWER_WORDS words."""
    sentences = re.split(r"(?<=[.!?])\s+", _clean(text))
    kept, words = [], 0
    for s in sentences:
        if not s or re.search(r"\d|=|%|https?://|[{}<>^]", s) or UNITS.search(s):
            continue
        # talk about the app rather than the question ("I can't find a film in your list…")
        if re.search(r"\b(films?|videos?|your list|the list|i can't find|i cannot find|i couldn't find)\b", s, re.I):
            continue
        n = len(s.split())
        if words + n > MAX_ANSWER_WORDS:
            break
        kept.append(s if s[-1] in ".!?" else s + ".")
        words += n
    return " ".join(kept)


def answer_in_words(req: AnswerRequest) -> WordAnswer:
    """A short answer in words for a question with no film; numbers are never allowed in it."""
    ranked = rank(req.question, req.films)
    best = ranked[0][1].id if ranked[0][0] > 0 else None
    title = _title(req.question)
    if not llm.is_configured():
        return WordAnswer(title=title, answer=NO_AI, film=best, on_topic=True, source="none")
    import json

    films = [{"id": f.id, "title": f.title} for f in req.films]
    messages = [{"role": "user", "content": json.dumps({"question": _clean(req.question), "films": films}, ensure_ascii=False)}]
    try:
        draft = llm._structured(ANSWER_SYSTEM, "", messages, AnswerDraft, "tutor", max_tokens=300, timeout_s=60)
    except llm.LLMError:
        return WordAnswer(title=title, answer=NO_ANSWER, film=best, on_topic=True, source="none")
    text = plain(draft.answer)
    if not text:
        return WordAnswer(title=title, answer=NO_ANSWER, film=best, on_topic=draft.on_topic, source="none")
    ids = {f.id for f in req.films}
    # a small model often marks everyday technology (a TV) as "not physics" while still explaining it, so the
    # closest experiment is hidden only when the answer itself declines the question
    declined = not draft.on_topic and re.search(r"\banswer (physics|science)\b|\bonly answer\b", text, re.I)
    film = None if declined else (draft.closest if draft.closest in ids else best)
    return WordAnswer(title=title, answer=text, film=film, on_topic=draft.on_topic, source="ai")
