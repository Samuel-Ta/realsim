"""Real footage, not synthetic: does the pipeline hold up on a real camera?

The videos are third-party and not committed; see samples/internet/README.md
for where to download them. Each test skips if its video is missing.
"""

from pathlib import Path

import cv2
import numpy as np
import pytest

from analysis import ball_radius_from_area, fit_flight
from calibration import Calibration, origin_below_edge
from tracking import color_from_sample, track_ball

SAMPLES = Path(__file__).parent.parent.parent / "samples" / "internet"
SERC = SAMPLES / "serc_tennis" / "video_clip_tennis_ball.v3.mov"


def frame(path: Path, index: int):
    cap = cv2.VideoCapture(str(path))
    cap.set(cv2.CAP_PROP_POS_FRAMES, index)
    ok, img = cap.read()
    cap.release()
    assert ok
    return img


@pytest.fixture(scope="module")
def serc():
    if not SERC.exists():
        pytest.skip(f"download {SERC.name} (see samples/internet/README.md)")
    track = track_ball(SERC, color_from_sample(frame(SERC, 31), (794, 307)))
    return track


def serc_fit(track, ruler_sigma_m):
    origin = origin_below_edge((150.0, 608.0), (433.0, 608.0))
    cal = Calibration.from_ruler((433.5, 608.0), (915.5, 608.0), 2.7, origin, length_sigma_m=ruler_sigma_m)
    x, y = cal.to_world(track.x_px, track.y_px)
    r = ball_radius_from_area(track.area_px, cal.m_per_px)
    return cal, fit_flight(track.t, x, y, cal.m_per_px, cal.scale_rel_sigma, cal.m_per_px, r)


def test_serc_tracking_finds_the_ball_and_nothing_else(serc):
    assert serc.fps == pytest.approx(29.97, abs=0.01)
    # Frames 2-53: the ball is in view (it enters at the left and leaves at the right).
    assert serc.found[2:54].all()
    # Out of view, only static things of a similar colour exist (posts, marks on the
    # floor, reflections); none of them is reported as the ball.
    assert not serc.found[[0, 1, 54, 55, 56, 57, 58, 59, 60, 61]].any()


@pytest.mark.parametrize("frame_index, point", [(10, (284.5, 433.8)), (20, (526.8, 269.9)), (40, (1010.1, 512.9))])
def test_serc_result_does_not_depend_on_where_the_ball_is_clicked(frame_index, point):
    if not SERC.exists():
        pytest.skip("video not downloaded")
    track = track_ball(SERC, color_from_sample(frame(SERC, frame_index), point))
    _, f = serc_fit(track, 0.1)
    assert f.frames_used[0] == 5 and f.frames_used[-1] == 42
    assert f.g.value == pytest.approx(9.58, abs=0.03)


def test_serc_fit_uses_the_main_arc_only(serc):
    _, f = serc_fit(serc, 0.1)
    # Bounce at frame 4, the next at frame 43: frames 5-42 are free flight.
    assert f.frames_used[0] == 5 and f.frames_used[-1] == 42
    assert f.frames_rejected == []
    assert f.residual_rms_px < 1.5
    assert 0.025 < f.ball_radius_m < 0.040  # a tennis ball is 3.3 cm in radius


def test_serc_g_agrees_with_9_81_given_the_stated_scale_uncertainty(serc):
    cal, f = serc_fit(serc, 0.1)
    assert cal.scale_rel_sigma == pytest.approx(0.1 / 2.7, rel=0.05)
    assert f.g.budget["calibration"] > 10 * f.g.budget["fit"]  # the scale, not the fit, limits this video
    assert abs(f.g.value - 9.81) < 2 * f.g.sigma


def test_serc_shows_why_scale_uncertainty_must_be_an_input(serc):
    """Assuming a ruler good to 0.5 mm, when the video states +-0.1 m, makes
    standard gravity look 'wrong' by several sigma: a false alarm."""
    _, f = serc_fit(serc, 0.0005)
    assert abs(f.g.value - 9.81) > 3 * f.g.sigma
