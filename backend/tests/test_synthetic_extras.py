"""The generator's extra knobs: a tilted launch and a file that misstates its frame rate."""

import math

import cv2
import pytest

from synthetic import SceneConfig, ball_centre, flight_time, generate


def test_tilted_launch_still_lands_on_the_floor():
    cfg = SceneConfig(launch_vy=0.5)
    t_f = flight_time(cfg)
    assert t_f > math.sqrt(2 * cfg.h / cfg.g)  # goes up first, so it is in the air longer
    x, y, phase = ball_centre(cfg, cfg.pre_launch + t_f)
    assert y == pytest.approx(cfg.ball_radius) and phase == "flight"
    _, y_top, _ = ball_centre(cfg, cfg.pre_launch + cfg.launch_vy / cfg.g)
    assert y_top == pytest.approx(cfg.h + cfg.ball_radius + cfg.launch_vy**2 / (2 * cfg.g))


def test_file_can_misstate_its_frame_rate(tmp_path):
    truth = generate(SceneConfig(fps=120, file_fps=30), tmp_path / "v.mp4")
    cap = cv2.VideoCapture(str(tmp_path / "v.mp4"))
    assert cap.get(cv2.CAP_PROP_FPS) == pytest.approx(30)
    assert truth.frames[1]["t"] == pytest.approx(1 / 120)  # the truth keeps real time
    cap.release()
