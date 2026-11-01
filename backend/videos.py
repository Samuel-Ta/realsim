"""Storage for uploaded experiment videos, and single-frame access for marking."""

import re
import uuid
from pathlib import Path
from typing import BinaryIO

import cv2

from synthetic import SceneConfig, generate

UPLOAD_DIR = Path(__file__).parent / "uploads"
MAX_BYTES = 300 * 1024 * 1024
ALLOWED_SUFFIXES = {".mp4", ".mov", ".m4v", ".avi", ".webm", ".mkv"}
_ID = re.compile(r"^[0-9a-f]{32}$")


class VideoError(ValueError):
    pass


def path_for(video_id: str) -> Path:
    if not _ID.match(video_id):
        raise VideoError("unknown video")
    matches = list(UPLOAD_DIR.glob(f"{video_id}.*"))
    if not matches:
        raise VideoError("unknown video")
    return matches[0]


def save_upload(stream: BinaryIO, filename: str) -> str:
    suffix = Path(filename or "").suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise VideoError(f"unsupported file type {suffix or '(none)'}; upload a video such as .mp4 or .mov")
    UPLOAD_DIR.mkdir(exist_ok=True)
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


def create_sample() -> str:
    """A synthetic experiment video (known motion) for trying the app without a recording."""
    UPLOAD_DIR.mkdir(exist_ok=True)
    video_id = uuid.uuid4().hex
    cfg = SceneConfig(v0=1.45, h=0.78, fps=60, noise_sigma=5, blur=0.5, seed=11)
    generate(cfg, UPLOAD_DIR / f"{video_id}.mp4")
    return video_id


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
    return dict(video_id=video_id, fps=fps, frame_count=frames, width=width, height=height, duration_s=frames / fps)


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


def frame_jpeg(video_id: str, index: int) -> bytes:
    ok, buf = cv2.imencode(".jpg", read_frame(video_id, index), [cv2.IMWRITE_JPEG_QUALITY, 92])
    if not ok:
        raise VideoError("could not encode frame")
    return buf.tobytes()
