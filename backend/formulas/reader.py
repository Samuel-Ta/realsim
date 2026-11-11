"""Reading a numerical problem without trusting a language model with the numbers.

1. Values: every number in the text with the unit written after it, parsed by the unit system, so
   each value has a dimension. A value can't be invented: it is a span of the text.
2. Topic: chapters ranked by the question's words (against their sections, concepts, formula titles
   and quantity names) and by whether their formulas use the dimensions of the values given.
3. Assignment: each value goes to a quantity of the same dimension, by the words around it; the
   unknown comes from the question clause ("how long" → a time, "how far" → a length ...).
4. The best few assignments, unknowns and topics are tried until the solver can answer; the
   reading that worked is returned with the solution, so the student sees how it was read.

A language model can still vote for a topic (stage 1 of the reader), but nothing here depends on it.
"""

from __future__ import annotations

import itertools
import math
import re
from dataclasses import dataclass, field
from functools import lru_cache

from quantities.dimensions import Dim, UnitError, parse_unit
from quantities.vocabulary import QUANTITIES

from .core import Formula
from .solver import Given, Solution, solve_problem

# --- 1. values in the text ---------------------------------------------------------------------

_NUMBER = re.compile(r"(?<![\w.^/])([-−]?\d+(?:[.,]\d+)*(?:\.\d+)?)(?:\s*(?:[x×*·]\s*10\s*\^?\s*\(?\s*([-−+]?\d+)\s*\)?|[eE]([-+]?\d+)))?")
_WORD_UNITS = {
    "days": "day", "day": "day", "hours": "h", "hour": "h", "hrs": "h", "minutes": "min", "minute": "min", "mins": "min", "years": "yr", "year": "yr",
    "seconds": "s", "second": "s", "secs": "s", "milliseconds": "ms", "microseconds": "µs", "nanoseconds": "ns",
    "metres": "m", "meters": "m", "metre": "m", "meter": "m", "centimetres": "cm", "centimeters": "cm", "millimetres": "mm", "millimeters": "mm", "kilometres": "km", "kilometers": "km",
    "nanometres": "nm", "nanometers": "nm", "micrometres": "µm", "micrometers": "µm",
    "grams": "g", "gram": "g", "kilograms": "kg", "kilogram": "kg", "tonnes": "t", "tonne": "t",
    "newtons": "N", "newton": "N", "joules": "J", "joule": "J", "kilojoules": "kJ", "watts": "W", "watt": "W", "kilowatts": "kW",
    "volts": "V", "volt": "V", "amps": "A", "amp": "A", "amperes": "A", "ampere": "A", "milliamps": "mA", "ohms": "Ω", "ohm": "Ω", "kilohms": "kΩ",
    "pascals": "Pa", "pascal": "Pa", "kelvin": "K", "hertz": "Hz", "kilohertz": "kHz", "megahertz": "MHz", "teslas": "T", "tesla": "T",
    "farads": "F", "microfarads": "µF", "henries": "H", "henry": "H", "coulombs": "C", "coulomb": "C", "microcoulombs": "µC",
    "degrees": "deg", "degree": "deg", "radians": "rad", "litres": "L", "liters": "L", "litre": "L", "liter": "L", "moles": "mol", "mole": "mol",
    "electronvolts": "eV", "atmospheres": "atm", "atmosphere": "atm", "percent": "%", "rpm": "rpm",
}


_UNIT_STOP = {"a", "an", "at", "in", "is", "of", "on", "to", "and", "as", "if", "it", "by", "for", "from", "with", "the", "or", "per"}


@dataclass
class Value:
    value: float
    unit: str
    dim: Dim
    start: int
    end: int
    before: list[str]  # words just before the number
    after: list[str]  # words just after the number and its unit


def _unit_after(text: str, pos: int) -> tuple[str, int]:
    """The longest unit written right after position `pos` ('' if none) and where it ends."""
    rest = text[pos:]
    m = re.match(r"\s*", rest)
    lead = m.end() if m else 0
    rest = rest[lead:]
    if rest[:2] in ("°C", "°F"):
        return rest[:2], pos + lead + 2
    per = re.match(r"per\s+([a-zA-Z]+)", rest)
    if per:
        word = per.group(1).lower()
        u = _WORD_UNITS.get(word, _WORD_UNITS.get(word + "s", per.group(1)))
        try:
            parse_unit(f"1/{u}")
            return f"1/{u}", pos + lead + per.end()
        except UnitError:
            pass
    tokens = re.findall(r"[^\s,;?!]+", rest[:40])
    for k in range(min(3, len(tokens)), 0, -1):
        cand = " ".join(tokens[:k])
        # trailing punctuation, and a closing bracket that isn't part of the unit: "(n = 1.5)", "10 A."
        while cand and (cand[-1] in ".:" or (cand[-1] == ")" and cand.count(")") > cand.count("("))):
            cand = cand[:-1]
        later = cand.split(" ")[1:]
        if any(w in _UNIT_STOP or (re.fullmatch(r"[a-zA-Z]{4,}", w) and w.lower() not in _WORD_UNITS) for w in later):
            continue  # "4 Ω resistor" is "Ω"; "30 m/s in 5 s" is "m/s", not "m/s × inches"
        if cand in _UNIT_STOP or not cand:
            break  # a lone "a", "in", "at" after a number is a word, not a unit
        if cand == "in" or cand == "In":
            break
        unit = _WORD_UNITS.get(cand.lower(), cand)
        try:
            parse_unit(unit)
        except UnitError:
            continue
        end = rest.find(tokens[k - 1]) + len(tokens[k - 1].rstrip(".:"))
        return unit, pos + lead + end
    return "", pos


def _words(s: str) -> list[str]:
    return [w for w in re.findall(r"[a-zA-Z][a-zA-Z-]*", s.lower())]


# Values the wording implies; each is shown to the student as read from the words.
IMPLIED: list[tuple[str, str, float, str]] = [
    (r"\bfrom rest\b|\bstarts? (?:at|from) rest\b|\bis (?:dropped|released)\b|\bdropped from\b|\breleased from rest\b", "initial_velocity", 0.0, "m/s"),
    (r"\b(?:comes?|brought|is brought) to (?:a )?(?:rest|stop)\b|\b(?:stops|stopped|halts)\b", "final_velocity", 0.0, "m/s"),
    (r"\bfirst[- ]order\b", "order", 1, "1"),
    (r"\bsecond[- ]order\b", "order", 2, "1"),
    (r"\bthird[- ]order\b", "order", 3, "1"),
    (r"\bfundamental\b|\bfirst harmonic\b", "harmonic_number", 1, "1"),
    (r"\bsecond harmonic\b", "harmonic_number", 2, "1"),
    (r"\bthird harmonic\b", "harmonic_number", 3, "1"),
    (r"\bground state\b", "quantum_number", 1, "1"),
    (r"in the (?:same )?direction of (?:the )?(?:force|motion|pull|push)|parallel to (?:the )?(?:force|motion)|along the direction of", "angle", 0.0, "deg"),
    (r"(?:hits|collides with|strikes|runs into|bumps into) (?:a |an |the )?(?:stationary|resting|parked|motionless)", "velocity_2", 0.0, "m/s"),
    (r"stationary (?:observer|listener|person)|observer (?:is )?(?:at rest|stationary)", "observer_speed", 0.0, "m/s"),
    (r"stationary (?:source|siren|speaker)|source (?:is )?(?:at rest|stationary)", "source_speed", 0.0, "m/s"),
]
_TWO = re.compile(r"\b(two|both|each of the two|2)\s+(?:identical\s+|equal\s+|similar\s+)?$", re.I)


def implied_values(text: str) -> list[tuple[str, float, str, str]]:
    out = []
    for pat, qid, value, unit in IMPLIED:
        m = re.search(pat, text, re.I)
        if m:
            out.append((qid, value, unit, m.group(0)))
    return out


def extract_values(text: str) -> list[Value]:
    text = text.replace("−", "-")
    out: list[Value] = []
    for m in _NUMBER.finditer(text):
        raw = m.group(1)
        hyphen = m.start() if raw.startswith("-") else m.start() - 1
        if hyphen >= 1 and text[hyphen] in "-‑" and text[hyphen - 1].isalpha():
            continue  # "Carbon-14", "U-235": part of a name, not a value
        exp = m.group(2) or m.group(3)
        base = float(raw.replace(",", "")) if raw.count(",") != 1 or "." in raw or len(raw.split(",")[1]) == 3 else float(raw.replace(",", "."))
        value = base * 10 ** int(exp) if exp else base
        unit, end = _unit_after(text, m.end())
        if not unit and text[m.end():m.end() + 1] == "c" and not text[m.end() + 1:m.end() + 2].isalpha():
            unit, end = "c", m.end() + 1  # 0.99c
        try:
            dim = parse_unit(unit or "1").dim
        except UnitError:
            unit, dim = "", parse_unit("1").dim
        before = _words(text[max(0, m.start() - 60):m.start()])[-5:]
        after = _words(text[end:end + 40])[:3]
        out.append(Value(value, unit or "1", dim, m.start(), end, before, after))
        if _TWO.search(text[max(0, m.start() - 30):m.start()]):
            out.append(Value(value, unit or "1", dim, m.start(), end, before, after))  # "two 1000 kg masses": both
    return out


# --- 2. topics ------------------------------------------------------------------------------------

_STOP = set("a an the of to in on at is are was be by for with from as and or it its this that what which how find calculate determine work out its into than then when if its their there these those does do much many".split())

# question phrases that say what kind of quantity is asked for
_ASK_DIMS = [
    (r"how much time|what time|when does|when will|how long (?:does it take|will it take|did it take|is it in|to|until|before|for|after)", "T"),
    (r"how far|how high|how deep|how tall|what distance|what height", "L"),
    (r"how fast|what speed|what velocity", "V"),
    (r"how much energy|how much work|how much heat", "E"),
    (r"how much force|what force", "F"),
    (r"how many|what fraction", "1"),
]
_DIM_OF = {"T": parse_unit("s").dim, "L": parse_unit("m").dim, "V": parse_unit("m/s").dim, "E": parse_unit("J").dim, "F": parse_unit("N").dim, "1": parse_unit("1").dim}

# extra words that name quantities (beyond their names)
SYNONYMS: dict[str, list[str]] = {
    "voltage": ["battery", "volts", "voltage", "potential difference", "pd", "supply", "connected across"],
    "emf": ["emf", "battery", "cell"],
    "current": ["current", "amps", "flows"],
    "resistance": ["resistor", "resistance", "ohm"],
    "height": ["height", "high", "dropped", "tall", "falls", "above"],
    "pendulum_length": ["pendulum", "length", "long", "string"],
    "half_life": ["half-life", "half life", "halflife"],
    "remaining_nuclei": ["remain", "remaining", "left"],
    "initial_nuclei": ["from", "initially", "start", "sample", "originally"],
    "relative_speed": ["moving", "travels", "speed", "velocity", "at"],
    "frequency": ["frequency", "hz", "light of", "oscillates"],
    "work_function": ["work function", "metal"],
    "wavelength": ["wavelength"],
    "wave_speed": ["travels", "speed", "sound travels", "wave speed"],
    "kinetic_energy": ["kinetic energy", "kinetic"],
    "mass": ["mass", "kg", "ball", "car", "block", "object", "weighs"],
    "speed": ["speed", "velocity", "moving", "travelling", "traveling"],
    "temperature_1": ["at", "initially", "initial", "starts"],
    "temperature_2": ["to", "heated", "cooled", "final", "new"],
    "pressure_gas_1": ["at", "initially", "initial", "and"],
    "pressure_gas_2": ["new pressure", "final pressure", "new", "final"],
    "max_kinetic_energy": ["maximum kinetic energy", "kinetic energy", "emitted electrons", "electrons"],
    "refractive_index_1": ["from", "air", "first", "travelling in"],
    "refractive_index_2": ["into", "glass", "water", "second", "enters"],
    "incidence_angle": ["incidence", "incident", "hits", "strikes"],
    "refraction_angle": ["refraction", "refracted", "bends"],
    "rest_energy": ["converted", "released", "completely", "annihilated", "into energy"],
    "rest_mass": ["converted", "mass"],
    "distance_from_wire": ["from it", "from the wire", "away", "distance"],
    "temperature_change": ["raise", "rise", "by", "increase", "change", "warm"],
    "specific_heat": ["specific heat", "heat capacity"],
    "initial_velocity": ["from", "initially", "starts", "initial"],
    "final_velocity": ["to", "reaches", "final", "after"],
    "equivalent_resistance": ["equivalent", "total", "combined", "effective"],
    "resistance_1": ["resistors", "first"],
    "range": ["range", "how far", "land", "lands", "horizontal distance", "from the base"],
    "launch_speed": ["thrown", "launched", "fired", "kicked", "projected", "horizontally", "at", "with a speed", "initial speed"],
    "amount": ["moles", "mol", "how many moles"],
    "grating_spacing": ["line spacing", "spacing", "grating", "lines"],
    "proper_length": ["at rest", "rest length", "long"],
    "contracted_length": ["appear", "appears", "measured", "observed", "from earth", "how long"],
    "pressure_difference": ["below the surface", "ignoring atmospheric", "gauge", "extra pressure"],
    "magnetic_force": ["force", "acts"],
    "gravitational_force": ["gravitational force", "attraction", "force between"],
    "mass_1": ["masses", "first", "two"],
    "mass_2": ["masses", "second", "and"],
    "charge_1": ["charges", "first"],
    "charge_2": ["charges", "second", "and"],
    "impulse": ["impulse"],
    "acceleration": ["acceleration", "deceleration", "decelerates", "accelerates", "slows", "retardation"],
    "object_height": ["tall", "high", "height", "object"],
    "object_distance": ["placed", "from", "in front", "away", "distance"],
    "image_height": ["image height", "how tall", "image size"],
    "voltage_primary": ["primary", "input", "reduces", "from", "steps"],
    "voltage_secondary": ["secondary", "output", "to"],
    "turns_secondary": ["secondary", "turns on the secondary"],
    "turns_primary": ["primary", "turns on the primary"],
    "time": ["how long", "until", "takes", "time", "after", "in", "for"],
    "proper_time": ["at rest", "rest", "lives", "lifetime", "own", "ticks", "on the spaceship", "on board", "clock on", "measured on"],
    "dilated_time": ["moving", "observed", "lab", "how long", "live", "on earth", "earth", "passes", "observer"],
    "length": ["long", "length", "string"],
    "latent_heat": ["latent heat", "of fusion", "of vaporisation", "of vaporization"],
    "observer_speed": ["observer", "listener"],
    "source_speed": ["approaches", "approaching", "moving", "siren", "source", "at"],
    "source_frequency": ["frequency", "siren", "emits", "of"],
    "observed_frequency": ["hear", "hears", "observed", "detected", "measured"],
    "velocity_1": ["moving", "first", "at"],
    "mass_1": ["masses", "first", "two", "trolley", "car", "ball"],
    "resistance_2": ["and", "second"],
}


def _qwords(qid: str) -> set[str]:
    q = QUANTITIES[qid]
    ws = {w for w in set(_words(q.name)) | set(qid.split("_")) if w not in _STOP and not w.isdigit()}
    for s in SYNONYMS.get(qid, []):
        ws |= set(_words(s))  # synonyms may be small words on purpose ("from", "into")
    sym = re.sub(r"\\[a-zA-Z]+|[^a-zA-Z]", "", q.tex.split("_")[0])
    if 0 < len(sym) <= 2:
        ws.add(sym.lower())  # "n = 1.5" names the refractive index
    return ws


@lru_cache(maxsize=1)
def _topic_docs() -> dict[str, tuple[set[str], list[Formula]]]:
    from curriculum.model import load

    from .library import in_section

    docs = {}
    for b in load():
        for c in b.chapters:
            fs = in_section(c.id)
            if not fs:
                continue
            words = set(_words(c.title)) | set(_words(b.title))
            for s in c.sections:
                words |= set(_words(s.title))
                for concept in s.concepts:
                    words |= set(_words(concept))
            for f in fs:
                words |= set(_words(f.title))
                for qid in f.vars.values():
                    words |= _qwords(qid)
            docs[c.id] = ({w for w in words if w not in _STOP and len(w) > 2}, fs)
    return docs


def _stem(w: str) -> str:
    return w[:-1] if len(w) > 4 and w.endswith("s") and not w.endswith("ss") else w


TOPIC_HINTS: list[tuple[str, str, float]] = [
    (r"\d\s*c\b|speed of light|relativistic|lorentz|time dilation|length contraction", "relativity.special", 4.0),
    (r"half-?life|decay constant|radioactiv|isotope|nuclei", "nuclear.radioactivity", 3.0),
    (r"impulse|collision|collides|momentum", "momentum", 3.0),
    (r"projectile|thrown horizontally|launched|cliff", "mechanics.kinematics", 2.0),
    (r"grating|double slit|young", "wave_optics", 3.0),
    (r"photon|photoelectric|work function|de broglie", "modern.quanta", 3.0),
    (r"buoyan|submerged|floats?|upthrust", "fluids.fluid_statics", 2.0),
    (r"orbit|satellite|planet|gravitational force", "gravitation", 2.5),
    (r"\bmelt|\bboil|\bfreez|latent|vapori[sz]|condens|specific heat", "thermo.temperature_heat", 4.0),
    (r"doppler|siren|approach\w* (?:a |an |the )?(?:stationary )?(?:observer|listener)|moving (?:towards|away from) (?:a |an |the )?(?:observer|listener)", "sound.doppler", 4.0),
    (r"\bstring\b|guitar|violin|harmonic|fundamental|organ pipe|closed pipe|open pipe", "waves.superposition", 3.0),
    (r"organ pipe|closed pipe|open pipe|pipe closed|pipe open", "sound.sound_waves", 3.0),
    (r"collides|collision|stick together|trolleys?", "momentum.collisions", 3.0),
]


def rank_topics(text: str, values: list[Value], vote: str | None = None) -> list[tuple[str, float]]:
    docs = _topic_docs()
    qwords = {_stem(w) for w in _words(text) if w not in _STOP and len(w) > 2}
    df: dict[str, int] = {}
    for words, _ in docs.values():
        for w in {_stem(x) for x in words}:
            df[w] = df.get(w, 0) + 1
    n = len(docs)
    scored = []
    for tid, (words, fs) in docs.items():
        stems = {_stem(w) for w in words}
        lexical = sum(math.log(1 + n / df[w]) for w in qwords if w in stems)
        dims = {QUANTITIES[q].dim.e for f in fs for q in f.vars.values()}
        dim_hits = sum(1 for v in values if v.unit != "1" and v.dim.e in dims)
        dim_miss = sum(1 for v in values if v.unit != "1" and v.dim.e not in dims)
        hint = sum(w for pat, prefix, w in TOPIC_HINTS if (tid == prefix or tid.startswith(prefix + ".")) and re.search(pat, text, re.I))
        score = lexical + 1.5 * dim_hits - 3.0 * dim_miss + hint + (3.0 if vote == tid else 0.0)
        scored.append((tid, score))
    scored.sort(key=lambda x: -x[1])
    return scored


# --- 3. assignment ----------------------------------------------------------------------------


def _question_clause(text: str) -> str:
    parts = re.split(r"(?<=[.?!])\s+", text.strip())
    asks = [p for p in parts if "?" in p or re.search(r"\b(find|calculate|determine|work out|what|how|show)\b", p, re.I)]
    return asks[-1] if asks else parts[-1]


def _target_scores(text: str, qids: list[str]) -> list[tuple[str, float]]:
    clause = _question_clause(text).lower()
    words = {_stem(w) for w in _words(clause) if w not in _STOP}
    want_dims = [_DIM_OF[d] for pat, d in _ASK_DIMS if re.search(pat, clause)]
    out = []
    for q in qids:
        qw = {_stem(w) for w in _qwords(q)}
        name = {_stem(w) for w in _words(QUANTITIES[q].name) if w not in _STOP}
        uncovered = len(name - words) / max(1, len(name))
        if any(all(_stem(w) in words for w in _words(syn) if w not in _STOP) and _words(syn) for syn in SYNONYMS.get(q, [])):
            uncovered = 0.0  # a synonym names it ("moles" for the amount of substance)
        score = len(words & qw) + 0.5 * sum(1 for s in SYNONYMS.get(q, []) if " " in s and s in clause)
        if score > 0:
            score -= 0.4 * uncovered  # "resistance" asked: plain resistance beats "equivalent resistance"
        if want_dims and any(QUANTITIES[q].dim.same(d) for d in want_dims):
            score += 1.5
        out.append((q, score))
    out.sort(key=lambda x: -x[1])
    return out


def _value_candidates(v: Value, qids: list[str], text: str) -> list[tuple[str, float]]:
    # words next to the number count double: "6 cm tall … placed" is a height, not a distance
    weights: dict[str, float] = {}
    for i, w in enumerate(reversed(v.before)):
        if w not in _STOP or i < 2:
            weights[_stem(w)] = max(weights.get(_stem(w), 0.0), 2.0 if i == 0 else 1.0)
    for i, w in enumerate(v.after):
        if w not in _STOP:
            weights[_stem(w)] = max(weights.get(_stem(w), 0.0), 2.0 if i == 0 else 1.0)
    near = " ".join(v.before[-3:] + v.after[:2])
    out = []
    for q in qids:
        qq = QUANTITIES[q]
        if not qq.dim.same(v.dim):
            continue
        if qq.sign == "+" and v.value <= 0:
            continue
        score = sum(weights.get(w, 0.0) for w in {_stem(x) for x in _qwords(q)}) + 0.5 * sum(1 for s in SYNONYMS.get(q, []) if " " in s and s in near)
        out.append((q, score))
    out.sort(key=lambda x: -x[1])
    return out


@dataclass
class Reading:
    topic: str
    givens: list[Given]
    target: str
    solution: Solution
    notes: list[str] = field(default_factory=list)


def read_and_solve(text: str, vote: str | None = None, max_topics: int = 3, max_tries: int = 300) -> Reading | None:
    """The best reading of a numerical problem that the formula engine can solve, or None.

    Readings are scored: how well the unknown matches the question (weighted most), how well each
    value matches its quantity, numbered quantities taken in the order written (R₁ before R₂), the
    topic's rank, and a penalty for values the answer doesn't use.
    """
    values = extract_values(text)
    implied = implied_values(text)
    if not values and not implied:
        return None
    ranked = rank_topics(text, values, vote)[:max_topics]
    docs = _topic_docs()
    best: tuple[float, Reading] | None = None
    for rank, (tid, topic_score) in enumerate(ranked):
        fs = docs[tid][1]
        qids = sorted({q for f in fs for q in f.vars.values()})
        cand = []
        for i, v in enumerate(values):
            k = sum(1 for w in values[:i] if w.dim.same(v.dim) and w.unit != "1") + 1 if v.unit != "1" else None
            cs = [(q, sc + (1.0 if k and q.endswith(f"_{k}") else 0.0)) for q, sc in _value_candidates(v, qids, text)]
            cs.sort(key=lambda x: -x[1])
            cand.append(cs[:4] or [(None, 0.0)])
        targets = _target_scores(text, qids)[:4]
        options = []
        for combo in itertools.product(*cand):
            assigned = [(v, q) for v, (q, _) in zip(values, combo) if q is not None]
            qs = [q for _, q in assigned]
            if len(set(qs)) != len(qs):
                continue
            order = sum(0.6 for (v1, q1), (v2, q2) in zip(assigned, assigned[1:]) if _numbered(q1, q2))
            vscore = sum(s for _, s in combo) + order
            for target, tscore in targets:
                if target not in qs and tscore > 0:  # the question must name what it asks for
                    options.append((3.0 * tscore + vscore, assigned, target))
        options.sort(key=lambda o: -o[0])
        for score, assigned, target in options[:max_tries]:
            if best is not None and score - 0.5 * rank + 0.2 * topic_score <= best[0]:
                break  # nothing later in this topic can beat the best reading found
            givens = [Given(q, v.value, v.unit) for v, q in assigned]
            stated = {g.quantity for g in givens}
            extra = [(qid, val, unit, words) for qid, val, unit, words in implied if qid not in stated and qid != target and qid in qids]
            givens += [Given(qid, val, unit) for qid, val, unit, _ in extra]
            try:
                sol = solve_problem(fs, givens, target, text)
            except (ValueError, KeyError):
                continue
            if sol.value is None or not sol.ok:
                continue
            total = score - 1.5 * len(sol.unused) - 0.5 * rank + 0.2 * topic_score
            if best is None or total > best[0]:
                notes = [f"{v.value:g} {v.unit if v.unit != '1' else ''} → {QUANTITIES[q].name}".replace("  ", " ") for v, q in assigned]
                notes += [f"“{words}” → {QUANTITIES[qid].name} = {val:g} {unit if unit != '1' else ''}".strip() for qid, val, unit, words in extra if qid in {g.quantity for g in sol_givens(sol)}]
                best = (total, Reading(tid, givens, target, sol, notes))
            break  # the best-scoring solvable reading of this topic
    return best[1] if best else None


def _numbered(q1: str, q2: str) -> bool:
    """q1 and q2 are consecutive numbered variants of one quantity (resistance_1, resistance_2)."""
    m1, m2 = re.fullmatch(r"(.+)_(\d)", q1), re.fullmatch(r"(.+)_(\d)", q2)
    return bool(m1 and m2 and m1.group(1) == m2.group(1) and int(m2.group(2)) == int(m1.group(2)) + 1)


def sol_givens(sol: Solution) -> list[Given]:
    return [Given(g["quantity"], g["value"], g["unit"]) for g in sol.givens]
