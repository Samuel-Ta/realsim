"""The film director: any "why" or "how" question turned into a short 3D film, when no physics template fits.

1. Look it up: the question's topic on Wikipedia (free, no key), so the facts come from a source, not from memory.
2. Plan: the AI writes a storyboard from those facts: a few props (what is on the desk) and 4 to 7 shots, each a line
   for Dr. Toby and one visual from RealSim's 3D kit (show, cut open, flow, wave, beam, zoom in, pulse, spin). The AI
   writes no code and no numbers; code checks every part of the plan and repairs or drops what breaks the rules.
3. Props: each named object is looked up on Poly Pizza (free CC0 / CC-BY low-poly models, when a key is set) and
   cached; otherwise the kit draws it from simple shapes.
The frontend turns the storyboard into shots and camera moves (frontend/src/shorts/directed.tsx).

AI: Google's Gemini (free tier) when GEMINI_API_KEY is set, which plans much better; otherwise the local model.
"""

from __future__ import annotations

import hashlib
from urllib.parse import quote
import json
import os
import re
from pathlib import Path
from typing import Literal

import httpx
from pydantic import BaseModel, Field, ValidationError

import llm

# Wikimedia asks every program to name itself with a way to reach its author
UA = {"User-Agent": "RealSimBot/1.0 (https://devpost.com/software/realsim; student project for the STEM2Connect AI Hackathon) python-httpx", "Api-User-Agent": "RealSim/1.0 (student hackathon project)"}
CACHE = Path(__file__).parent / "cache" / "models"
GEMINI = "https://generativelanguage.googleapis.com/v1beta"
POLY = "https://api.poly.pizza/v1.1"

Look = Literal["box", "screen", "sphere", "cylinder", "disc", "ring", "coil", "tube", "cone", "panel", "person", "sun", "cloud", "drop"]
Kind = Literal["show", "cutaway", "flow", "wave", "beam", "zoom", "pulse", "spin"]
LABS = {
    "engine:optics": "lenses, mirrors and light rays",
    "engine:circuits": "batteries, bulbs, current and electric circuits",
    "engine:fields": "electric charges and fields",
    "engine:pendulum": "pendulums and swinging",
    "engine:waves": "waves on a string, sound and notes",
    "engine:orbits": "gravity, orbits and satellites",
    "engine:gas": "gases, pressure, heat and molecules",
    "engine:projectile": "throwing and launching things",
    "engine:atwood": "pulleys and weights",
    "engine:ballistic": "momentum and collisions",
    "engine:worlds": "gravity and weight on other planets",
    "falling": "falling objects and air resistance",
    "incline": "slopes, friction and sliding",
}


class Prop(BaseModel):
    id: str
    name: str
    look: Look = "box"
    color: str = "#c9cdd2"
    size: Literal["small", "medium", "large"] = "medium"
    model_url: str | None = None  # a cached 3D model, served by RealSim
    credit: str | None = None


class Visual(BaseModel):
    kind: Kind = "show"
    target: str = ""
    to: str | None = None
    parts: list[str] = Field(default_factory=list)
    color: str | None = None
    label: str | None = None


class StoryShot(BaseModel):
    say: str
    visual: Visual = Field(default_factory=Visual)


class Storyboard(BaseModel):
    """What the AI writes."""

    title: str = ""
    props: list[Prop]
    shots: list[StoryShot]
    answer: str = ""
    closest_lab: str = "none"


class DirectRequest(BaseModel):
    question: str = Field(min_length=3, max_length=300)


class Source(BaseModel):
    title: str
    url: str


class DirectedFilm(BaseModel):
    title: str
    props: list[Prop]
    shots: list[StoryShot]
    answer: str
    lab: str | None
    source: Source | None
    ai: Literal["gemini", "ollama", "anthropic"]
    notes: list[str]


class CantDirect(Exception):
    pass


# ---------- 1. look it up ----------

QWORDS = set("how does do did can could would will is are was were why what when where which who whom whose the a an of to in on for and or it its it's my your our their this that these those work works working happen happens make makes made".split())


def topic_query(question: str) -> str:
    words = [w for w in re.findall(r"[A-Za-z0-9'-]+", question) if w.lower() not in QWORDS]
    return " ".join(words) or question


def article_title(question: str) -> str | None:
    """The English Wikipedia article that best explains the question, named by Gemini (a quick guess; None without it)."""
    if not os.getenv("GEMINI_API_KEY", "").strip():
        return None
    try:
        got = gemini_json('Name the ONE English Wikipedia article that best explains the physics or science behind the question. Reply with JSON only: {"title": "Exact article title"}', question.strip(), timeout=15)
        t = str(got.get("title", "")).strip()
        return t[:120] or None
    except (CantDirect, httpx.HTTPError, ValueError, KeyError, AttributeError):
        return None


def wikipedia(question: str, timeout: float = 12.0) -> tuple[Source, str] | None:
    """The best English Wikipedia article for the question, and its introduction as plain text."""
    q = topic_query(question)
    named = article_title(question)
    try:
        with httpx.Client(headers=UA, timeout=timeout, follow_redirects=True) as c:
            if named:
                e = c.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={"action": "query", "prop": "extracts", "exintro": 1, "explaintext": 1, "redirects": 1, "titles": named, "format": "json"},
                )
                if e.status_code == 200 and "json" in e.headers.get("content-type", ""):
                    pages = [p for p in e.json().get("query", {}).get("pages", {}).values() if "missing" not in p]
                    if pages and (pages[0].get("extract") or "").strip():
                        title = pages[0].get("title", named)
                        return Source(title=title, url=f"https://en.wikipedia.org/wiki/{title.replace(' ', '_')}"), pages[0]["extract"].strip()[:3000]
            r = c.get("https://en.wikipedia.org/w/api.php", params={"action": "query", "list": "search", "srsearch": q, "srlimit": 3, "format": "json"})
            if r.status_code != 200 or "json" not in r.headers.get("content-type", ""):
                WIKI_ERROR.append(f"Wikipedia answered {r.status_code}: {r.text[:200]}")
                return None
            s = r.json()
            hits = [h["title"] for h in s.get("query", {}).get("search", [])]
            if not hits:
                return None
            title = hits[0]
            e = c.get(
                "https://en.wikipedia.org/w/api.php",
                params={"action": "query", "prop": "extracts", "exintro": 1, "explaintext": 1, "redirects": 1, "titles": title, "format": "json"},
            ).json()
            pages = list(e.get("query", {}).get("pages", {}).values())
            text = (pages[0].get("extract") or "").strip() if pages else ""
            if not text:
                return None
            title = pages[0].get("title", title)
            return Source(title=title, url=f"https://en.wikipedia.org/wiki/{title.replace(' ', '_')}"), text[:3000]
    except (httpx.HTTPError, ValueError, KeyError) as e:
        WIKI_ERROR.append(f"{type(e).__name__}: {e}"[:300])
        return None


WIKI_ERROR: list[str] = []

# ---------- 2. plan ----------

KIT = """The 3D kit (each shot shows ONE visual):
- show: the camera looks at one prop (target); label = what to notice.
- cutaway: the target opens into its layers or inner parts, listed in "parts" (outside first, 2 to 5 short names).
- flow: glowing particles stream from target to "to" (electricity, signals, heat, water, blood, air ...).
- wave: a wave travels from target to "to" (radio waves, sound, light as a wave).
- beam: a beam of light goes from target to "to".
- zoom: the camera dives into the target and shows its tiny units, named in parts[0] (pixels, cells, atoms, molecules ...).
- pulse: the target glows and pulses (energy, heat, a charge, a sound being made).
- spin: the target turns (motors, wheels, turbines, planets).
Prop looks (used when no 3D model is found): box, screen, sphere, cylinder, disc, ring, coil, tube, cone, panel, person, sun,
cloud, drop."""

PLAN = """You are Dr. Toby, RealSim's physics tutor. Plan a short 3D explainer film that answers a student's
question, for a 14-year-old. Use the facts given (from Wikipedia) and only well-established science.

{kit}

Write JSON only, in exactly this shape:
{{"title": "the question, cleaned up",
  "props": [{{"id": "p1", "name": "television", "look": "screen", "color": "#2b2e3a", "size": "medium"}}, ...],
  "shots": [{{"say": "one or two short sentences Dr. Toby says", "visual": {{"kind": "show", "target": "p1", "to": null, "parts": [], "color": "#7fd3ff", "label": "short on-screen label"}}}}, ...],
  "answer": "the answer in one or two plain sentences",
  "closest_lab": "one of: {labs}, or none"}}

Rules:
- 2 to 4 props: the real objects the story needs, each named the way a shop would name it, in as few words as possible
  ("microwave", not "microwave oven"; "magnet", "battery", "light bulb"), so a 3D model of it can be found.
- 4 to 7 shots, in story order: start with the everyday thing, then go inside it, end with the answer.
- every "say" is under 25 words, in plain words; NO numbers, digits, formulas or units anywhere;
- each visual uses props by their id; flow, wave and beam need both "target" and "to";
- labels are one to four words."""


def _gemini_models(key: str) -> list[str]:
    r = httpx.get(f"{GEMINI}/models", headers={"x-goog-api-key": key}, params={"pageSize": 200}, timeout=15)
    r.raise_for_status()
    names = []
    for m in r.json().get("models", []):
        n = m.get("name", "").removeprefix("models/")
        if "generateContent" in m.get("supportedGenerationMethods", []) and "flash" in n and not re.search(r"image|tts|live|audio|embed|thinking-exp|omni|preview|exp|latest", n):
            names.append(n)
    # newest first; Flash-Lite before full Flash: it answers in seconds, while full Flash is often busy on the free tier
    ver = lambda n: [int(x) for x in re.findall(r"\d+", n)][:3]  # noqa: E731
    return sorted([n for n in names if "lite" in n], key=ver, reverse=True) + sorted([n for n in names if "lite" not in n], key=ver, reverse=True)


_model_cache: dict[str, object] = {}


def _candidates(key: str) -> list[str]:
    """The Flash models to try, best first: GEMINI_MODEL if set, then the newest Flash models this key can use."""
    if "list" not in _model_cache:
        try:
            _model_cache["list"] = _gemini_models(key)
        except httpx.HTTPError:
            _model_cache["list"] = []
    found = list(_model_cache["list"])  # type: ignore[arg-type]
    first = [m for m in [os.getenv("GEMINI_MODEL", "").strip(), _model_cache.get("m")] if m]
    out = [m for m in first + found if m]
    return list(dict.fromkeys(out)) or ["gemini-flash-latest"]


def _think(model: str) -> dict:
    """Keep the model's thinking short: much faster, and enough for a storyboard."""
    if os.getenv("GEMINI_THINKING", "low") == "default":
        return {}
    if re.search(r"gemini-[3-9]", model):
        return {"thinkingConfig": {"thinkingLevel": "low"}}
    if "2.5" in model:
        return {"thinkingConfig": {"thinkingBudget": 0 if "lite" in model or "flash" in model else 512}}
    return {}


def gemini_json(system: str, user: str, timeout: float = 30.0, models: list[str] | None = None) -> dict:
    """One JSON answer from Gemini. A busy (503), rate-limited (429) or missing (404) model hands over to the next one."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise CantDirect("No Gemini key.")
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.7},
    }
    busy: list[str] = []
    for model in (models or _candidates(key))[:3]:
        b = {**body, "generationConfig": {**body["generationConfig"], **_think(model)}}
        try:
            r = httpx.post(f"{GEMINI}/models/{model}:generateContent", headers={"x-goog-api-key": key}, json=b, timeout=timeout)
            if r.status_code == 400 and "think" in r.text.lower():
                r = httpx.post(f"{GEMINI}/models/{model}:generateContent", headers={"x-goog-api-key": key}, json=body, timeout=timeout)
        except httpx.TimeoutException:
            busy.append(f"{model} timed out")
            continue
        if r.status_code in (404, 429, 500, 503):
            busy.append(f"{model} {r.status_code}")
            continue
        r.raise_for_status()
        _model_cache["m"] = model
        parts = r.json()["candidates"][0]["content"]["parts"]
        text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
        return json.loads(re.sub(r"^```(?:json)?|```$", "", text.strip()).strip())
    raise CantDirect("Gemini is busy or over its free limit right now (" + ", ".join(busy) + ").")


HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def _say(text: str, limit: int = 30) -> str | None:
    t = re.sub(r"\s+", " ", text or "").strip().strip('"')
    if not t or re.search(r"\d", t):
        return None
    words = t.split()
    if len(words) > limit:
        t = " ".join(words[:limit]).rstrip(",;:") + "."
    return t if t[-1] in ".!?" else t + "."


def clean(sb: Storyboard) -> tuple[Storyboard, list[str]]:
    """Apply the rules to the AI's plan; every repair is noted."""
    notes: list[str] = []
    props: list[Prop] = []
    rename: dict[str, str] = {}  # the AI's prop ids -> p1, p2 ...
    for p in sb.props[:4]:
        name = re.sub(r"[^A-Za-z '-]", "", p.name).strip()[:40]
        if not name or p.id in rename:
            continue
        pid = f"p{len(props) + 1}"
        rename[p.id] = pid
        props.append(Prop(id=pid, name=name, look=p.look, color=p.color if HEX.match(p.color or "") else "#c9cdd2", size=p.size))
    if not props:
        raise CantDirect("The plan had nothing to show.")
    ids = {p.id for p in props}
    shots: list[StoryShot] = []
    for s in sb.shots[:7]:
        say = _say(s.say)
        if say is None:
            notes.append("Dropped a line that had a number in it.")
            continue
        v = s.visual
        target = rename.get(v.target, props[0].id)
        to = rename.get(v.to or "")
        to = to if to and to != target else None
        kind = v.kind
        if kind in ("flow", "wave", "beam") and to is None:
            others = [p.id for p in props if p.id != target]
            if others:
                to = others[0]
            else:
                kind = "pulse"
        parts = [re.sub(r"[^A-Za-z '-]", "", x).strip()[:24] for x in v.parts if re.sub(r"[^A-Za-z '-]", "", x).strip()][:5]
        if kind == "cutaway" and len(parts) < 2:
            kind = "show"
        if kind == "zoom" and not parts:
            parts = ["tiny parts"]
        label = re.sub(r"[^A-Za-z '-]", "", v.label or "").strip()[:28] or None
        color = v.color if HEX.match(v.color or "") else None
        shots.append(StoryShot(say=say, visual=Visual(kind=kind, target=target, to=to, parts=parts, color=color, label=label)))
    if len(shots) < 3:
        raise CantDirect("The plan was too short.")
    answer = _say(sb.answer, 45) or shots[-1].say
    lab = sb.closest_lab if sb.closest_lab in LABS else None
    title = re.sub(r"\s+", " ", sb.title).strip() or ""
    return Storyboard(title=title, props=props, shots=shots, answer=answer, closest_lab=lab or "none"), notes


def gemini_status(probe: bool = False, model: str | None = None) -> dict:
    """Whether the Gemini key works, and which model it uses (the key itself is never returned)."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        return {"configured": False, "ok": False, "model": None, "error": "No GEMINI_API_KEY in backend/.env."}
    try:
        found = _gemini_models(key)
    except httpx.HTTPStatusError as e:
        return {"configured": True, "ok": False, "model": None, "error": f"Google answered {e.response.status_code}: {e.response.text[:300]}"}
    except httpx.HTTPError as e:
        return {"configured": True, "ok": False, "model": None, "error": f"Couldn't reach Google: {e}"}
    if probe and found:
        import time

        t0 = time.monotonic()
        try:
            reply = gemini_json('Reply with JSON only: {"ok": true}', "Are you there?", timeout=60, models=[model] if model else None)
            return {"configured": True, "ok": True, "model": _model_cache.get("m"), "probe_s": round(time.monotonic() - t0, 1), "reply": reply}
        except Exception as e:  # noqa: BLE001 - a diagnostic: report whatever went wrong
            detail = getattr(getattr(e, "response", None), "text", "")[:400]
            return {"configured": True, "ok": False, "model": _model_cache.get("m"), "probe_s": round(time.monotonic() - t0, 1), "error": f"{type(e).__name__}: {e} {detail}"}
    return {"configured": True, "ok": bool(found), "model": os.getenv("GEMINI_MODEL") or _model_cache.get("m") or (found[0] if found else None), "models": found[:8], "error": None if found else "No Flash model is available."}


GEMINI_NOTE: list[str] = []


def plan(question: str, facts: str) -> tuple[Storyboard, Literal["gemini", "ollama", "anthropic"]]:
    system = PLAN.format(kit=KIT, labs=", ".join(LABS))
    user = json.dumps({"question": question.strip(), "facts": facts or "(no article found: use well-established science only)"}, ensure_ascii=False)
    if os.getenv("GEMINI_API_KEY", "").strip():
        last: Exception | None = None
        for _ in range(2):
            try:
                return Storyboard.model_validate(gemini_json(system, user)), "gemini"
            except CantDirect as e:  # e.g. the free daily limit is used up: the local model takes over
                last = e
                break
            except (ValidationError, ValueError, KeyError, httpx.HTTPError) as e:
                last = e
        GEMINI_NOTE.append(f"Gemini didn't work ({str(last)[:200]}), so the local model planned the film.")
        if not llm.is_configured():
            raise CantDirect(f"Gemini's plan didn't work: {last}")
    if not llm.is_configured():
        raise CantDirect("No AI is available to plan the film.")
    try:
        sb = llm._structured(system, "", [{"role": "user", "content": user}], Storyboard, "tutor", max_tokens=1400, timeout_s=150)
    except llm.LLMError as e:
        raise CantDirect(str(e)) from e
    return sb, "anthropic" if llm.provider() == "anthropic" else "ollama"


# ---------- 3. props: free 3D models ----------


POLY_ERROR: list[str] = []


def find_model(name: str) -> tuple[str, str | None] | None:
    """(served URL, credit) of a cached low-poly model for this object, from Poly Pizza; None without a key or a match."""
    key = os.getenv("POLYPIZZA_KEY", "").strip()
    if not key:
        return None
    slug = hashlib.sha1(name.lower().encode()).hexdigest()[:16]
    meta = CACHE / f"{slug}.json"
    glb = CACHE / f"{slug}.glb"
    if glb.exists() and meta.exists():
        return f"/api/assets/{slug}.glb", json.loads(meta.read_text()).get("credit")
    try:
        r = httpx.get(f"{POLY}/search/{quote(name)}", headers={"X-Auth-Token": key, **UA}, params={"Limit": 8}, timeout=12)
        r.raise_for_status()
        results = r.json().get("results", [])
        pick = None
        for m in results:
            lic = str(m.get("Licence", m.get("License", "")))
            tri = m.get("TriangleCount") or 0
            # the model's title must name the object (every word of it): a search for "microwave oven" can return an oven
            title = str(m.get("Title", "")).lower()
            named = all(w.rstrip("s") in title for w in name.lower().split())
            if named and m.get("Download") and ("CC0" in lic or "CC-BY" in lic or "CC BY" in lic) and tri < 60000 and not m.get("Animated"):
                pick = m
                break
        if not pick:
            POLY_ERROR.append(f"No free model for {name!r} among {len(results)} results.")
            return None
        d = httpx.get(pick["Download"], headers={"X-Auth-Token": key, **UA}, timeout=30, follow_redirects=True)
        d.raise_for_status()
        if len(d.content) > 15_000_000:
            return None
        CACHE.mkdir(parents=True, exist_ok=True)
        glb.write_bytes(d.content)
        lic = str(pick.get("Licence", pick.get("License", "")))
        who = (pick.get("Creator") or {}).get("Username", "")
        credit = None if "CC0" in lic else f"“{pick.get('Title', name)}” by {who} (poly.pizza) {lic}"
        meta.write_text(json.dumps({"credit": credit, "id": pick.get("ID"), "title": pick.get("Title")}))
        return f"/api/assets/{slug}.glb", credit
    except (httpx.HTTPError, ValueError, KeyError) as e:
        POLY_ERROR.append(f"{type(e).__name__}: {str(e)[:200]}")
        return None


def asset_path(name: str) -> Path | None:
    if not re.fullmatch(r"[0-9a-f]{16}\.glb", name):
        return None
    p = CACHE / name
    return p if p.exists() else None


# ---------- all together ----------


def direct(req: DirectRequest) -> DirectedFilm:
    found = wikipedia(req.question)
    source, facts = found if found else (None, "")
    GEMINI_NOTE.clear()
    raw, ai = plan(req.question, facts)
    sb, notes = clean(raw)
    notes = GEMINI_NOTE[:1] + notes
    if source is None:
        notes.append("No Wikipedia article was found, so the film rests on the AI's general knowledge.")
    props = []
    for p in sb.props:
        m = find_model(p.name)
        props.append(p.model_copy(update={"model_url": m[0], "credit": m[1]}) if m else p)
    title = sb.title if sb.title.endswith("?") else (req.question.strip()[:1].upper() + req.question.strip()[1:]).rstrip("?") + "?"
    return DirectedFilm(title=title, props=props, shots=sb.shots, answer=sb.answer, lab=None if sb.closest_lab == "none" else sb.closest_lab, source=source, ai=ai, notes=notes)
