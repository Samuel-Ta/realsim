"""Mystery experiments: a virtual lab for students without one.

RealSim generates a synthetic experiment video (clearly labelled as such) that
may hide one thing the stated problem doesn't say: lower gravity, a slower
push, a taller table, a tilted edge, a rotated camera or a slow-motion file. Or
nothing at all. The student measures and compares as usual, picks a suspect,
and asks for the answer. The case is kept on the server until then.

The effects are deterministic changes to the scene, and every explanation
names the row or check in the comparison that shows it.
"""

import json
import uuid
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

import videos
from synthetic import SceneConfig, generate

RULER_M = 0.50


@dataclass(frozen=True)
class Case:
    id: str
    title: str
    evidence: tuple[str, ...]  # comparison rows or checks that show it


CASES = [
    Case("none", "Nothing: the experiment matches the textbook", ("g", "v0", "landing_x")),
    Case("mars", "Weaker gravity: it was filmed on Mars", ("g",)),
    Case("slower", "The ball was pushed slower than stated", ("v0", "landing_x")),
    Case("taller", "The table is taller than stated", ("table_height",)),
    Case("tilted", "The edge tilts up: the ball left moving upwards", ("launch_angle",)),
    Case("rotated", "The camera was rotated", ("horizontal_accel",)),
    Case("slowmo", "Slow motion: the video's frame rate is wrong", ("g",)),
]
BY_ID = {c.id: c for c in CASES}


class MysteryError(ValueError):
    pass


def _path(video_id: str) -> Path:
    return videos.UPLOAD_DIR / f"{video_id}.mystery.json"


def is_mystery(video_id: str) -> bool:
    return _path(video_id).exists()


def create(seed: int | None = None, case_id: str | None = None) -> tuple[str, dict]:
    """Make a mystery video. Returns (video id, what the student is told)."""
    rng = np.random.default_rng(seed)
    case = BY_ID[case_id] if case_id else CASES[int(rng.integers(len(CASES)))]
    h = round(float(rng.uniform(0.70, 0.90)), 2)
    v0 = round(float(rng.uniform(1.20, 1.60)), 2)
    stated = {"table_height_m": h, "launch_speed_m_s": v0, "g_m_s2": 9.81}

    cfg = SceneConfig(h=h, v0=v0, g=9.81, ruler_length=RULER_M, noise_sigma=4, blur=0.4, seed=int(rng.integers(2**31)))
    real = {}
    if case.id == "mars":
        cfg = replace(cfg, g=3.71)
        real["g_m_s2"] = 3.71
    elif case.id == "slower":
        cfg = replace(cfg, v0=round(v0 * 0.8, 2))
        real["launch_speed_m_s"] = cfg.v0
    elif case.id == "taller":
        cfg = replace(cfg, h=round(h + 0.12, 2))
        real["table_height_m"] = cfg.h
    elif case.id == "tilted":
        cfg = replace(cfg, launch_vy=0.45)
        real["launch_vertical_speed_m_s"] = 0.45
    elif case.id == "rotated":
        cfg = replace(cfg, camera_roll=6.0)
        real["camera_rotation_deg"] = 6.0
    elif case.id == "slowmo":
        cfg = replace(cfg, fps=120.0, file_fps=30.0)
        real["recording_fps"] = 120.0
        real["file_fps"] = 30.0

    videos.UPLOAD_DIR.mkdir(exist_ok=True)
    videos.remove_old()
    video_id = uuid.uuid4().hex
    truth = generate(cfg, videos.UPLOAD_DIR / f"{video_id}.mp4")
    k = len(truth.frames) // 3
    record = {
        "case": case.id,
        "stated": stated,
        "real": real,
        # Where things are in the picture: for tests, never sent to the student.
        "marks": {
            "frame_index": k,
            "ball": [truth.frames[k]["x_px"], truth.frames[k]["y_px"]],
            "ruler_a": list(truth.ruler_px[0]),
            "ruler_b": list(truth.ruler_px[1]),
            "table_edge": list(truth.table_edge_px),
            "floor": list(truth.origin_px),
        },
    }
    _path(video_id).write_text(json.dumps(record))
    problem = (
        f"A small ball rolls along a table and leaves its edge {round(h * 100)} cm above the floor at {v0:.2f} m/s. "
        "Where does it land? A 50 cm ruler stands in the shot."
    )
    return video_id, {"problem": problem, "stated": stated, "ruler_length_m": RULER_M}


def _explain(case: str, stated: dict, real: dict) -> str:
    if case == "none":
        return (
            "Nothing was hidden. The video matches the stated table height and speed, with g = 9.81 m/s². Every "
            "comparison agreeing is the result: within the uncertainty, the textbook model works."
        )
    if case == "mars":
        return (
            "This experiment was set on Mars, where g = 3.71 m/s². The g row shows it: the measured g is far below "
            "9.81, while the launch speed and table height match what was stated."
        )
    if case == "slower":
        return (
            f"The ball really left the edge at {real['launch_speed_m_s']:.2f} m/s, not {stated['launch_speed_m_s']:.2f}. "
            "The launch speed row differs, and so does the landing distance. But the model fed the measured speed agrees: "
            "the physics was fine; the stated input was wrong."
        )
    if case == "taller":
        return (
            f"The table was really {real['table_height_m']:.2f} m tall, not {stated['table_height_m']:.2f} m. The table-height "
            "row compares the stated height with the height your marks measure."
        )
    if case == "tilted":
        return (
            f"The edge tilted up, so the ball left it moving upwards at {real['launch_vertical_speed_m_s']:.2f} m/s. The "
            "'Launch not horizontal' check shows it; the textbook model assumes a level launch, so the ball lands further out."
        )
    if case == "rotated":
        return (
            f"The camera was rotated by {real['camera_rotation_deg']:.0f}°. RealSim corrected this from the direction the ball "
            "falls and said so in the checks ('Camera rotation corrected'); the physics itself matches."
        )
    return (
        f"The video was recorded at {real['recording_fps']:.0f} fps, but the file says {real['file_fps']:.0f}, as slow-motion "
        "files often do. Time seemed to run 4× slower, so g came out 16× too small. Enter "
        f"{real['recording_fps']:.0f} under 'Recorded in slow motion?' and the measurement agrees."
    )


def reveal(video_id: str, guess: str) -> dict:
    if not _path(video_id).exists():
        raise MysteryError("this video isn't a mystery experiment")
    record = json.loads(_path(video_id).read_text())
    case = BY_ID[record["case"]]
    return {
        "correct": guess == case.id,
        "answer_id": case.id,
        "answer_title": case.title,
        "explanation": _explain(case.id, record["stated"], record["real"]),
        "evidence": list(case.evidence),
        "real": record["real"],
    }


def marks(video_id: str) -> dict:
    """Exact marks for a mystery video (tests only)."""
    return json.loads(_path(video_id).read_text())["marks"]
