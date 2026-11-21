"""Natural narration for the tutor: Piper, a free, offline neural voice that runs on this machine.

The voice model (about 60-120 MB) is downloaded once from the Piper voice library on first use and
kept in backend/voices/. Every line is synthesized once and cached in backend/tts_cache/, so repeated
lines (the scripted explanations) come back instantly. Nothing is sent to any outside service.

Pick another voice with the REALSIM_VOICE environment variable, e.g. en_GB-alan-medium.
See https://huggingface.co/rhasspy/piper-voices for the list.
"""

from __future__ import annotations

import hashlib
import io
import os
import threading
import urllib.request
import wave
from pathlib import Path

VOICE = os.environ.get("REALSIM_VOICE", "en_US-ryan-high")
HERE = Path(__file__).resolve().parent
VOICES = HERE / "voices"
CACHE = HERE / "tts_cache"
LIBRARY = "https://huggingface.co/rhasspy/piper-voices/resolve/main"

_lock = threading.Lock()
_voice = None


class Unavailable(RuntimeError):
    """The natural voice can't be used here (Piper not installed, or the model can't be fetched)."""


def _model_paths(name: str) -> tuple[Path, Path, str]:
    # "en_US-ryan-high" lives at en/en_US/ryan/high/en_US-ryan-high.onnx
    try:
        locale, speaker, quality = name.split("-", 2)
    except ValueError as e:
        raise Unavailable(f"Voice name should look like en_US-ryan-high, not {name!r}.") from e
    lang = locale.split("_")[0]
    folder = f"{lang}/{locale}/{speaker}/{quality}"
    return VOICES / f"{name}.onnx", VOICES / f"{name}.onnx.json", f"{LIBRARY}/{folder}/{name}"


def _download(url: str, dest: Path) -> None:
    tmp = dest.with_suffix(dest.suffix + ".part")
    try:
        with urllib.request.urlopen(url, timeout=60) as r, open(tmp, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
        tmp.replace(dest)
    except Exception as e:  # network or disk
        tmp.unlink(missing_ok=True)
        raise Unavailable(f"Couldn't download the voice model from {url}: {e}") from e


def _load():
    global _voice
    if _voice is not None:
        return _voice
    try:
        from piper import PiperVoice
    except ImportError as e:
        raise Unavailable("Piper isn't installed. Run: pip install piper-tts") from e
    model, config, url = _model_paths(VOICE)
    VOICES.mkdir(exist_ok=True)
    if not config.exists():
        _download(f"{url}.onnx.json", config)
    if not model.exists():
        _download(f"{url}.onnx", model)
    _voice = PiperVoice.load(model, config_path=config)
    return _voice


def speak_wav(text: str) -> bytes:
    """The line as a WAV file (cached)."""
    text = " ".join(text.split())
    if not text:
        raise ValueError("Nothing to say.")
    key = hashlib.sha1(f"{VOICE}\n{text}".encode()).hexdigest()
    cached = CACHE / f"{key}.wav"
    if cached.exists():
        return cached.read_bytes()
    with _lock:  # one synthesis at a time; the model isn't shared across threads
        voice = _load()
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            voice.synthesize_wav(text, w)
    data = buf.getvalue()
    CACHE.mkdir(exist_ok=True)
    cached.write_bytes(data)
    return data


def warm() -> None:
    """Load (and if needed download) the voice in the background, so the first line isn't slow."""

    def go() -> None:
        try:
            with _lock:
                _load()
        except Unavailable:
            pass

    threading.Thread(target=go, daemon=True).start()
