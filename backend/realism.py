"""Photographic surfaces for the 3D scenes, downloaded once and kept in backend/cache/real/ (served at /api/real/...).

- The desk: Poly Haven's "Oak Veneer 01" (CC0): colour, normal and roughness maps at 2K.
- The worlds: Solar System Scope's planet maps (CC BY 4.0, credited in the films that show them).

When a download fails, the scenes keep their painted look.
"""

from __future__ import annotations

import threading
import time
from pathlib import Path

import httpx

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache" / "real"
UA = {"User-Agent": "RealSim/1.0 (student project for the STEM2Connect AI Hackathon; https://github.com/Samuel-Ta/realsim)"}

_PH = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/oak_veneer_01/oak_veneer_01"
_SSS = "https://www.solarsystemscope.com/textures/download"
SOURCES = {
    "desk/color.jpg": f"{_PH}_diff_2k.jpg",
    "desk/normal.jpg": f"{_PH}_nor_gl_2k.jpg",
    "desk/rough.jpg": f"{_PH}_rough_2k.jpg",
    "planets/mercury.jpg": f"{_SSS}/2k_mercury.jpg",
    "planets/venus.jpg": f"{_SSS}/2k_venus_atmosphere.jpg",
    "planets/earth.jpg": f"{_SSS}/2k_earth_daymap.jpg",
    "planets/moon.jpg": f"{_SSS}/2k_moon.jpg",
    "planets/mars.jpg": f"{_SSS}/2k_mars.jpg",
    "planets/jupiter.jpg": f"{_SSS}/2k_jupiter.jpg",
    "planets/saturn.jpg": f"{_SSS}/2k_saturn.jpg",
    "planets/uranus.jpg": f"{_SSS}/2k_uranus.jpg",
    "planets/neptune.jpg": f"{_SSS}/2k_neptune.jpg",
}
_failed: dict[str, float] = {}  # a source that just failed isn't asked again for ten minutes
_lock = threading.Lock()  # one download at a time: the page asks for several maps at once


def fetch(name: str) -> Path | None:
    """The cached file for `name` (one of SOURCES), downloading it the first time; None if it can't be had."""
    url = SOURCES.get(name)
    if url is None:
        return None
    path = CACHE / name
    if path.exists():
        return path
    with _lock:
        if path.exists():
            return path
        if time.time() - _failed.get(name, 0) < 600:
            return None
        return _download(name, url, path)


def _download(name: str, url: str, path: Path) -> Path | None:
    try:
        r = httpx.get(url, headers=UA, timeout=25, follow_redirects=True)
        r.raise_for_status()
        if not r.headers.get("content-type", "").startswith("image/") or len(r.content) < 10_000:
            raise ValueError("not an image")
    except (httpx.HTTPError, ValueError):
        _failed[name] = time.time()
        return None
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".part")
        tmp.write_bytes(r.content)
        tmp.replace(path)
    except OSError:
        return None
    return path
