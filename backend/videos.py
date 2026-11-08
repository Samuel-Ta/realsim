"""Storage for uploaded experiment videos, and single-frame access for marking."""

import json
import math
from collections import OrderedDict
import os
import re
import time
import uuid
from dataclasses import replace
from pathlib import Path
from typing import BinaryIO

import cv2
import numpy as np

from synthetic import SceneConfig, generate

UPLOAD_DIR = Path(__file__).parent / "uploads"
MAX_BYTES = 300 * 1024 * 1024
ALLOWED_SUFFIXES = {".mp4", ".mov", ".m4v", ".avi", ".webm", ".mkv"}
_ID = re.compile(r"^[0-9a-f]{32}$")
# Uploads older than this are deleted when new ones arrive, so a server's disk can't fill up.
MAX_AGE_S = float(os.getenv("REALSIM_UPLOAD_TTL_HOURS", "24")) * 3600


class VideoError(ValueError):
    pass


def path_for(video_id: str) -> Path:
    if not _ID.match(video_id):
        raise VideoError("unknown video")
    matches = [p for p in UPLOAD_DIR.glob(f"{video_id}.*") if p.suffix.lower() in ALLOWED_SUFFIXES]
    if not matches:
        raise VideoError("unknown video")
    return matches[0]


def remove_old(max_age_s: float | None = None) -> int:
    """Delete stored videos (and their truth files) older than max_age_s. Returns the count."""
    max_age_s = MAX_AGE_S if max_age_s is None else max_age_s
    if not UPLOAD_DIR.exists():
        return 0
    cutoff = time.time() - max_age_s
    removed = 0
    for p in UPLOAD_DIR.iterdir():
        if p.is_file() and p.stat().st_mtime < cutoff:
            p.unlink(missing_ok=True)
            removed += 1
    return removed


def save_upload(stream: BinaryIO, filename: str) -> str:
    suffix = Path(filename or "").suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise VideoError(f"unsupported file type {suffix or '(none)'}; upload a video such as .mp4 or .mov")
    UPLOAD_DIR.mkdir(exist_ok=True)
    remove_old()
    video_id = uuid.uuid4().hex
    path = UPLOAD_DIR / f"{video_id}{suffix}"
    written = 0
    with path.open("wb") as out:
        while chunk := stream.read(1024 * 1024):
            written += len(chunk)
            if written > MAX_BYTES:
                out.close()
                path.unlink(missing_ok=True)
                raise VideoError(f"video is larger than {MAX_BYTES // (1024 * 1024)} MB; trim it to the throw")
            out.write(chunk)
    try:
        info(video_id)
    except VideoError:
        path.unlink(missing_ok=True)
        raise
    return video_id


SAMPLE = SceneConfig(v0=1.45, h=0.78, fps=60, noise_sigma=5, blur=0.5)


def create_sample(seed: int | None = None) -> str:
    """A synthetic experiment video (known motion) for trying the app without a recording.

    Each sample is a slightly different throw, like a real repeat: the launch
    speed varies by about 1.5%, and so do the noise and the launch timing.
    The true values are stored next to the video.
    """
    UPLOAD_DIR.mkdir(exist_ok=True)
    remove_old()
    video_id = uuid.uuid4().hex
    cfg = sample_config(seed)
    generate(cfg, UPLOAD_DIR / f"{video_id}.mp4")
    _truth_path(video_id).write_text(json.dumps({"g": cfg.g, "v0": cfg.v0, "h": cfg.h, "ball_diameter": 2 * cfg.ball_radius}))
    return video_id


def sample_config(seed: int | None = None) -> SceneConfig:
    rng = np.random.default_rng(seed)
    v0 = round(SAMPLE.v0 * (1 + rng.normal(0, 0.015)), 3)
    # Keep the filmed scene identical across repeats (same camera, same set-up):
    # the scene's width is set by where the ball ends up, so adjust the time on
    # the floor to make that the same for every launch speed.
    t_flight = math.sqrt(2 * SAMPLE.h / SAMPLE.g)
    end_x = SAMPLE.v0 * (t_flight + SAMPLE.post_landing)
    return replace(
        SAMPLE,
        v0=v0,
        post_landing=end_x / v0 - t_flight,
        launch_phase=float(rng.uniform(0, 1)),
        seed=int(rng.integers(2**31)),
    )


def _truth_path(video_id: str) -> Path:
    return UPLOAD_DIR / f"{video_id}.truth.json"


def truth(video_id: str) -> dict | None:
    """The true g, v0 and h of a synthetic sample; None for real videos."""
    p = _truth_path(video_id)
    return json.loads(p.read_text()) if p.exists() else None


def info(video_id: str) -> dict:
    cap = cv2.VideoCapture(str(path_for(video_id)))
    try:
        if not cap.isOpened():
            raise VideoError("this file could not be read as a video")
        fps = cap.get(cv2.CAP_PROP_FPS)
        frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        ok, _ = cap.read()
    finally:
        cap.release()
    if not ok or fps <= 0 or width <= 0:
        raise VideoError("this file could not be read as a video")
    known = truth(video_id)
    mystery = (UPLOAD_DIR / f"{video_id}.mystery.json").exists()
    return dict(
        video_id=video_id,
        fps=fps,
        frame_count=frames,
        width=width,
        height=height,
        duration_s=frames / fps,
        synthetic=known is not None or mystery,
        truth=known,
    )


def read_frame(video_id: str, index: int):
    cap = cv2.VideoCapture(str(path_for(video_id)))
    try:
        cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, index))
        ok, frame = cap.read()
    finally:
        cap.release()
    if not ok:
        raise VideoError(f"frame {index} is not in the video")
    return frame


_frame_cache: OrderedDict[tuple[str, int], bytes] = OrderedDict()
FRAME_CACHE_SIZE = 400


def prepare_frames(video_id: str, first: int, last: int, stride: int = 1) -> int:
    """Decode a run of frames in one pass and keep them, so a replay can fetch them at once."""
    cap = cv2.VideoCapture(str(path_for(video_id)))
    count = 0
    try:
        cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, first))
        for i in range(max(0, first), last + 1):
            if (i - first) % stride:
                if not cap.grab():
                    break
                continue
            ok, frame = cap.read()
            if not ok:
                break
            ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 88])
            if ok:
                _frame_cache[(video_id, i)] = buf.tobytes()
                count += 1
                while len(_frame_cache) > FRAME_CACHE_SIZE:
                    _frame_cache.popitem(last=False)
    finally:
        cap.release()
    return count


def frame_jpeg(video_id: str, index: int) -> bytes:
    cached = _frame_cache.get((video_id, index))
    if cached is not None:
        return cached
    ok, buf = cv2.imencode(".jpg", read_frame(video_id, index), [cv2.IMWRITE_JPEG_QUALITY, 92])
    if not ok:
        raise VideoError("could not encode frame")
    return buf.tobytes()
