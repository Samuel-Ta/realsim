"""Answers to questions, kept on disk: asking the same question again replays the same film at once.

That saves the free Gemini allowance (no new plan, and the film's voice is already saved) and makes a demo repeatable:
rehearse a question once, and the recording plays the same film with no waiting. Questions match when they read the
same ignoring case, spacing and the final question mark. Delete backend/cache/asked/ (or set REALSIM_REMEMBER=off)
to get fresh films.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
FOLDER = HERE / "cache" / "asked"
VERSION = "1"  # bump when the shape of a saved answer changes


def same(question: str) -> str:
    return re.sub(r"[\s?!.]+$", "", " ".join(question.lower().split()))


def _path(kind: str, question: str, extra: str = "") -> Path:
    h = hashlib.sha1(f"{VERSION}\n{kind}\n{same(question)}\n{extra}".encode()).hexdigest()[:20]
    return FOLDER / f"{kind}-{h}.json"


def on() -> bool:
    return os.getenv("REALSIM_REMEMBER", "on").strip().lower() not in ("off", "0", "no", "false")


def get(kind: str, question: str, extra: str = "") -> dict | None:
    if not on():
        return None
    try:
        return json.loads(_path(kind, question, extra).read_text("utf-8"))
    except (OSError, ValueError):
        return None


def put(kind: str, question: str, value: dict, extra: str = "") -> None:
    if not on():
        return
    try:
        FOLDER.mkdir(parents=True, exist_ok=True)
        p = _path(kind, question, extra)
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(value, ensure_ascii=False), "utf-8")
        tmp.replace(p)
    except OSError:
        pass  # a full or read-only disk only costs the shortcut
