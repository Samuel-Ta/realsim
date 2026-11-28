"""Dr. Toby's voice from Google's Gemini text-to-speech (free tier), with Piper as the backup.

The free tier allows only a few voice requests a day (about 10 per model), so lines are never voiced one request at a time.
All the lines of a film that aren't voiced yet go into ONE request, read with a long pause between them; code then finds
those pauses in the sound and cuts it into one clip per line. Every clip is kept in backend/cache/voice/, so a line that
has been voiced once plays for free from then on, and asking the same question again costs nothing.

When Gemini can't voice a film (no key, today's limit reached, busy, or the sound can't be cut cleanly), the player uses
Piper on this computer for the whole film, so one film never switches voices halfway.

This can't cost money: without a billing account on the Google project, Google answers "over the limit", never a bill.
The day's limit resets at midnight Pacific time (11 am in Dubai).

Settings (backend/.env): GEMINI_API_KEY (needed), GEMINI_VOICE (default Puck), GEMINI_TTS_MODEL (try this model first),
GEMINI_TTS=off (Piper only), GEMINI_TTS_SPARE (how many of the day's requests may voice films nobody asked about; default 4).
"""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import io
import json
import os
import re
import struct
import threading
import time
import wave
from pathlib import Path

import httpx
import numpy as np

GEMINI = "https://generativelanguage.googleapis.com/v1beta"
HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache" / "voice"
STATE = CACHE / "state.json"
RATE = 24000
# best voice first; Pro TTS has no free tier
PREFERRED = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"]
STYLE = (
    "Warm, curious and upbeat, like a kind science teacher explaining something amazing to a twelve-year-old. "
    "Clear and unhurried. Leave a long pause between paragraphs."
)
STYLE_VERSION = "1"  # part of every clip's name: changing the style re-voices lines instead of mixing old and new
MAX_LINES = 30
MAX_CHARS = 3200

_lock = threading.Lock()  # one Gemini voice request at a time (a second request for the same lines then finds them cached)
_models: dict[str, list[str]] = {}
LAST: dict[str, str] = {}  # the last thing that went wrong, for /api/voice/status


class NoVoice(Exception):
    """Gemini can't voice these lines right now; the reason is in the message."""


# ---------- settings and the day's bookkeeping ----------


def key() -> str:
    return os.getenv("GEMINI_API_KEY", "").strip()


def voice_name() -> str:
    return os.getenv("GEMINI_VOICE", "").strip() or "Puck"


def enabled() -> bool:
    return bool(key()) and os.getenv("GEMINI_TTS", "on").strip().lower() not in ("off", "0", "no", "false")


def pacific_day(now: dt.datetime | None = None) -> str:
    """Google's daily limits reset at midnight Pacific time. (Worked out by hand: Windows Python has no time zone data.)"""
    now = now or dt.datetime.now(dt.timezone.utc)
    y = now.year
    # US daylight saving: from the second Sunday of March, 2 am, to the first Sunday of November, 2 am
    mar = dt.datetime(y, 3, 8 + (6 - dt.date(y, 3, 8).weekday()) % 7, 10, tzinfo=dt.timezone.utc)
    nov = dt.datetime(y, 11, 1 + (6 - dt.date(y, 11, 1).weekday()) % 7, 9, tzinfo=dt.timezone.utc)
    offset = -7 if mar <= now < nov else -8
    return (now + dt.timedelta(hours=offset)).date().isoformat()


def _state() -> dict:
    try:
        s = json.loads(STATE.read_text("utf-8"))
    except (OSError, ValueError):
        s = {}
    today = pacific_day()
    if s.get("day") != today:
        s = {"day": today, "used": {}, "out": [], "no_free": s.get("no_free", {}), "failed": []}
    # a model without a free tier is tried again after a week, in case Google adds one
    s["no_free"] = {m: d for m, d in s.get("no_free", {}).items() if (dt.date.fromisoformat(today) - dt.date.fromisoformat(d)).days < 7}
    return s


def _save(s: dict) -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, indent=1), "utf-8")
    tmp.replace(STATE)


def spare_allowance() -> int:
    try:
        return max(0, int(os.getenv("GEMINI_TTS_SPARE", "4")))
    except ValueError:
        return 4


# ---------- the clips ----------


def norm(line: str) -> str:
    return " ".join(line.split())


def clip_id(line: str) -> str:
    return hashlib.sha1(f"{voice_name()}\n{STYLE_VERSION}\n{norm(line)}".encode()).hexdigest()[:20]


def clip_path(cid: str) -> Path | None:
    if not re.fullmatch(r"[0-9a-f]{20}", cid):
        return None
    p = CACHE / f"{cid}.wav"
    return p if p.exists() else None


def _wav(samples: np.ndarray, rate: int = RATE) -> bytes:
    pcm = np.clip(samples * 32767.0, -32768, 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def decode(data: bytes, mime: str = "") -> tuple[np.ndarray, int]:
    """Gemini's sound as samples from -1 to 1: a WAV file (the newer API) or bare 16-bit PCM (the older one)."""
    rate = int(m.group(1)) if (m := re.search(r"rate=(\d+)", mime)) else RATE
    channels = 1
    pcm = data
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        i, pcm = 12, b""
        while i + 8 <= len(data):
            tag, size = data[i : i + 4], struct.unpack("<I", data[i + 4 : i + 8])[0]
            body = data[i + 8 : i + 8 + size]  # a streamed WAV may say its data is longer than it is: take what's there
            if tag == b"fmt ":
                channels, rate = struct.unpack("<HI", body[2:8])
            elif tag == b"data":
                pcm = body
                break
            i += 8 + size + (size & 1)
    pcm = pcm[: len(pcm) // (2 * channels) * 2 * channels]
    x = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    if channels > 1:
        x = x.reshape(-1, channels).mean(axis=1)
    return x, rate


# ---------- cutting one long reading into lines ----------

FRAME = 0.01  # seconds
BETA = 1.0  # how much a line's length counts against a long pause, when cutting


def spoken_len(text: str) -> int:
    """About how many letters a line has when read out: numbers take longer to say than to write."""

    def said(m: re.Match) -> str:
        whole, _, frac = m.group(0).replace(",", "").partition(".")
        return "x" * (6 * len(whole) + (7 + 5 * len(frac) if frac else 0))

    t = re.sub(r"\d[\d,]*(?:\.\d+)?", said, norm(text))
    t = t.replace("%", " percent").replace("×", " times ")
    return max(1, len(t))


def split(x: np.ndarray, rate: int, lines: list[str]) -> list[np.ndarray]:
    """Cut a reading of `lines` (a long pause between each) into one clip per line.

    The pauses are the quiet stretches in the sound. Lines are read at a fairly even pace, so line k should end about
    where its share of the text ends; of all the pauses, the ones chosen are long and near those places (best overall,
    in order). Then each clip is checked against its line's length, and the cut is refused if anything looks off."""
    n = len(lines)
    hop = max(1, int(rate * FRAME))
    frames = len(x) // hop
    if frames < 10:
        raise NoVoice("The sound came back empty.")
    rms = np.sqrt(np.mean(x[: frames * hop].reshape(frames, hop) ** 2, axis=1))
    loud = rms > max(0.004, 0.06 * float(np.percentile(rms, 95)))
    spoken = np.flatnonzero(loud)
    if not len(spoken):
        raise NoVoice("The sound came back silent.")
    s0, s1 = int(spoken[0]), int(spoken[-1]) + 1
    if n == 1:
        return [_trim(x, rate, s0 * hop, s1 * hop)]
    # the quiet stretches inside the speech, at least 0.12 s long
    gaps: list[tuple[float, float, int, int]] = []  # (centre s, length s, first frame, end frame)
    i = s0
    while i < s1:
        if not loud[i]:
            j = i
            while j < s1 and not loud[j]:
                j += 1
            if j - i >= 12:
                gaps.append(((i + j) / 2 * FRAME, (j - i) * FRAME, i, j))
            i = j
        else:
            i += 1
    if len(gaps) < n - 1:
        raise NoVoice(f"Found {len(gaps)} pauses for {n} lines.")
    weight = [spoken_len(t) for t in lines]
    total = float(sum(weight))
    span = (s1 - s0) * FRAME
    want = [span * w / total for w in weight]  # about how long each line should take, its pause included
    centre = [g[0] for g in gaps]

    def bonus(j: int) -> float:
        return min(gaps[j][1], 1.5)

    def fit(d: float, k: int) -> float:
        # how far a line's length is from what its words need (scale-free, so an early error doesn't push the rest)
        return BETA * abs(np.log(max(d, 0.05) / want[k]))

    # best increasing choice of n-1 pauses: dynamic programming over (boundary, pause)
    G = len(gaps)
    NEG = -1e9
    best = np.full((n - 1, G), NEG)
    back = np.zeros((n - 1, G), dtype=int)
    t0, t1 = s0 * FRAME, s1 * FRAME
    for j in range(G):
        best[0, j] = bonus(j) - fit(centre[j] - t0, 0)
    for k in range(1, n - 1):
        for j in range(k, G):
            prev = best[k - 1, :j]
            if not len(prev):
                continue
            cand = prev - np.array([fit(centre[j] - centre[i], k) for i in range(j)])
            i = int(np.argmax(cand))
            if cand[i] > NEG / 2:
                best[k, j] = cand[i] + bonus(j)
                back[k, j] = i
    last = best[n - 2] - np.array([fit(t1 - c, n - 1) for c in centre])
    j = int(np.argmax(last))
    if last[j] <= NEG / 2:
        raise NoVoice("Couldn't place the pauses in order.")
    chosen = [j]
    for k in range(n - 2, 0, -1):
        j = int(back[k, j])
        chosen.append(j)
    chosen.reverse()
    # the pauses between lines are read alike; one much shorter than the rest is a pause inside a line, so a line is missing
    lens = sorted(gaps[j][1] for j in chosen)
    if lens[0] < 0.45 * lens[len(lens) // 2]:
        raise NoVoice("One pause between lines is much shorter than the others; a line may have been skipped.")
    cuts = [s0] + [(gaps[j][2] + gaps[j][3]) // 2 for j in chosen] + [s1]
    clips = [_trim(x, rate, cuts[k] * hop, cuts[k + 1] * hop) for k in range(n)]
    # each line should take about its share of the time; a clip far off means a pause was missed or a word was added
    talk = [len(c) / rate for c in clips]
    per_char = sum(talk) / total
    for k, (t, w) in enumerate(zip(talk, weight)):
        lo, hi = (0.25, 4.0) if w < 25 else (0.5, 2.0)
        if not lo <= t / (w * per_char) <= hi or t < 0.3:
            raise NoVoice(f"Line {k + 1} came out {t:.1f} s long, which doesn't fit its words.")
    rate_cps = total / sum(talk)
    if not 7 <= rate_cps <= 30:
        raise NoVoice(f"The reading pace ({rate_cps:.0f} letters a second) doesn't fit the text.")
    return clips


def _trim(x: np.ndarray, rate: int, a: int, b: int) -> np.ndarray:
    """A line's sound with the quiet cut off both ends, keeping a breath of space."""
    seg = x[a:b]
    hop = max(1, int(rate * FRAME))
    f = len(seg) // hop
    if f == 0:
        return seg
    rms = np.sqrt(np.mean(seg[: f * hop].reshape(f, hop) ** 2, axis=1))
    on = np.flatnonzero(rms > max(0.004, 0.06 * float(rms.max())))
    if not len(on):
        return seg
    start = max(0, on[0] * hop - int(0.05 * rate))
    end = min(len(seg), (on[-1] + 1) * hop + int(0.14 * rate))
    out = seg[start:end].copy()
    fade = min(len(out) // 4, int(0.012 * rate))
    if fade > 1:
        ramp = np.linspace(0, 1, fade, dtype=np.float32)
        out[:fade] *= ramp
        out[-fade:] *= ramp[::-1]
    return out


# ---------- asking Gemini ----------


def tts_models() -> list[str]:
    """The voice models this key can use, best first (listing models doesn't count against any limit)."""
    if "list" not in _models:
        try:
            r = httpx.get(f"{GEMINI}/models", headers={"x-goog-api-key": key()}, params={"pageSize": 200}, timeout=15)
            r.raise_for_status()
            names = [m.get("name", "").removeprefix("models/") for m in r.json().get("models", [])]
            _models["list"] = [n for n in names if "tts" in n and "pro" not in n]
        except (httpx.HTTPError, ValueError):
            _models["list"] = []
    found = _models["list"]
    first = [m for m in [os.getenv("GEMINI_TTS_MODEL", "").strip()] if m]
    ranked = [m for m in PREFERRED if not found or m in found] + sorted(set(found) - set(PREFERRED), reverse=True)
    return list(dict.fromkeys(first + ranked))


def _transcript(lines: list[str], model: str) -> str:
    # the newest models understand pause tags; for the others a paragraph break (and the style) makes the pause
    if "3.8" in model:
        return "\n\n<long pause>\n\n".join(lines)
    return "\n\n".join(lines)


def _ask(model: str, lines: list[str], timeout: float) -> tuple[bytes, str]:
    """One voice request. Returns the sound and its type, or raises httpx.HTTPStatusError / NoVoice."""
    h = {"x-goog-api-key": key()}
    text = _transcript(lines, model)
    body = {
        "model": model,
        "input": [{"type": "user_input", "content": [{"type": "text", "text": text, "annotations": [{"type": "speech_metadata", "style": STYLE}]}]}],
        "response_format": {"type": "audio"},
        "generation_config": {"speech_config": [{"voice": voice_name()}]},
    }
    r = httpx.post(f"{GEMINI}/interactions", headers=h, json=body, timeout=timeout)
    if r.status_code in (400, 404) and "quota" not in r.text.lower():
        # an older model: the generateContent way, with the delivery written before the text
        old = {
            "contents": [{"role": "user", "parts": [{"text": f"Read this aloud. {STYLE}\n\n{text}"}]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice_name()}}}},
        }
        r = httpx.post(f"{GEMINI}/models/{model}:generateContent", headers=h, json=old, timeout=timeout)
        r.raise_for_status()
        for p in r.json()["candidates"][0]["content"]["parts"]:
            if "inlineData" in p:
                return base64.b64decode(p["inlineData"]["data"]), p["inlineData"].get("mimeType", "")
        raise NoVoice(f"{model} sent no sound.")
    r.raise_for_status()
    audio = _find_audio(r.json())
    if not audio:
        raise NoVoice(f"{model} sent no sound.")
    return base64.b64decode(audio[-1]["data"]), str(audio[-1].get("mime_type") or audio[-1].get("mimeType") or "")


def _find_audio(obj: object) -> list[dict]:
    """Every audio part in a reply, wherever it sits (the docs show steps[].content[], but replies have changed shape before)."""
    found: list[dict] = []
    if isinstance(obj, dict):
        if obj.get("type") == "audio" and isinstance(obj.get("data"), str):
            found.append(obj)
        for v in obj.values():
            found += _find_audio(v)
    elif isinstance(obj, list):
        for v in obj:
            found += _find_audio(v)
    return found


def _limit_kind(text: str) -> str:
    """What a 429 means: 'none' (no free tier for this model), 'day' (today's limit is used up), or 'minute'."""
    if re.search(r'"quotaValue"\s*:\s*"0"|limit:\s*0\b', text):
        return "none"
    if re.search(r"per_?day|PerDay|requests_per_day", text, re.I):
        return "day"
    return "minute"


def _generate(lines: list[str], s: dict, timeout: float) -> tuple[list[np.ndarray], int, str]:
    tried: list[str] = []
    deadline = time.monotonic() + timeout
    for model in tts_models():
        if model in s["out"] or model in s["no_free"]:
            continue
        left = deadline - time.monotonic()
        if left < 10:
            tried.append("out of time")
            break
        try:
            data, mime = _ask(model, lines, left)
        except httpx.HTTPStatusError as e:
            code = e.response.status_code
            if code == 429:
                kind = _limit_kind(e.response.text)
                if kind == "none":
                    s["no_free"][model] = s["day"]
                elif kind == "day":
                    s["out"].append(model)
                tried.append(f"{model}: {'no free tier' if kind == 'none' else 'today’s limit reached' if kind == 'day' else 'too many requests this minute'}")
                _save(s)
                continue
            tried.append(f"{model}: {code}")
            if code in (500, 502, 503, 504, 404, 400):
                continue
            break
        except httpx.TimeoutException:
            tried.append(f"{model}: timed out")
            continue
        except (httpx.HTTPError, NoVoice, KeyError, ValueError) as e:
            tried.append(f"{model}: {str(e)[:120]}")
            continue
        s["used"][model] = s["used"].get(model, 0) + 1
        _save(s)
        x, rate = decode(data, mime)
        return split(x, rate, lines), rate, model
    raise NoVoice("; ".join(tried) or "No Gemini voice model is available to this key.")


def film(lines: list[str], mode: str = "cached", timeout: float = 75.0) -> dict:
    """The film's lines with Gemini's voice: a clip for each line (None where there's no clip yet).

    mode "cached" only looks; "now" voices the missing lines (someone is waiting for this film);
    "spare" voices them only while the day's allowance for films nobody asked about lasts."""
    texts = [norm(t) for t in lines]
    ids = [clip_id(t) if t else None for t in texts]

    def answer(reason: str | None = None) -> dict:
        clips = [f"/api/voice/clip/{c}.wav" if c and clip_path(c) else None for c in ids]
        full = all(c or not t for c, t in zip(clips, texts))
        out = {"voice": "gemini" if full else "piper", "name": voice_name(), "clips": clips}
        if reason and not full:
            out["reason"] = reason
        return out

    if not enabled():
        return answer("Gemini's voice is off (no GEMINI_API_KEY, or GEMINI_TTS=off).")
    first = answer()
    if first["voice"] == "gemini" or mode == "cached":
        return first
    with _lock:
        missing = list(dict.fromkeys(t for t, c in zip(texts, ids) if t and not clip_path(c)))  # type: ignore[arg-type]
        if not missing:
            return answer()
        s = _state()
        if mode == "spare" and sum(s["used"].values()) >= spare_allowance():
            return answer("Today's spare voice requests are used up; saving the rest for questions.")
        batch_id = hashlib.sha1("\n".join(missing).encode()).hexdigest()[:12]
        if batch_id in s.get("failed", []):
            return answer("These lines couldn't be voiced cleanly earlier today.")
        missing = missing[:MAX_LINES]
        while len(missing) > 1 and sum(len(t) for t in missing) > MAX_CHARS:
            missing.pop()
        t0 = time.monotonic()
        try:
            clips, rate, model = _generate(missing, s, timeout)
        except NoVoice as e:
            LAST["error"] = str(e)
            if any(w in str(e) for w in ("pause", "doesn't fit", "came out", "skipped")):
                s.setdefault("failed", []).append(batch_id)
                _save(s)
            return answer(str(e))
        CACHE.mkdir(parents=True, exist_ok=True)
        for t, c in zip(missing, clips):
            p = CACHE / f"{clip_id(t)}.wav"
            tmp = p.with_suffix(".part")
            tmp.write_bytes(_wav(c, rate))
            tmp.replace(p)
        LAST["made"] = f"{len(missing)} lines with {model} in {time.monotonic() - t0:.1f} s"
        LAST.pop("error", None)
    return answer()


def status(probe: bool = False) -> dict:
    s = _state()
    out = {
        "enabled": enabled(),
        "voice": voice_name(),
        "used_today": s["used"],
        "limit_reached_today": s["out"],
        "no_free_tier": sorted(s["no_free"]),
        "clips_saved": len(list(CACHE.glob("*.wav"))) if CACHE.exists() else 0,
        "day_resets": "midnight Pacific time",
        **LAST,
    }
    if probe and enabled():
        _models.pop("list", None)
        out["models"] = tts_models()
    return out
