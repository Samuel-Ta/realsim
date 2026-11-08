"""Real footage, not synthetic: does the pipeline hold up on a real camera?

The videos are third-party and not committed; see samples/internet/README.md
for where to download them. Each test skips if its video is missing.
"""

import shutil
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

import api
import videos

from analysis import ball_radius_from_area, fit_flight, travel_direction
from calibration import Calibration, origin_below_edge
from tracking import ball_diameter_px, blob_area_at, color_from_sample, track_ball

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


# --- Tracker mechanics pack (Open Source Physics) ------------------------------
# No scale is in these shots, so only scale-free results are checked: which ball
# is followed, the direction of travel, how well the path fits a parabola, and
# the launch angle (a ratio of velocities).

TRACKER = SAMPLES / "tracker_mechanics"


def tracker_clip(name, frame_index, point):
    path = TRACKER / name
    if not path.exists():
        pytest.skip(f"download mechanics_videos.zip (see samples/internet/README.md) for {name}")
    img = frame(path, frame_index)
    color = color_from_sample(img, point)
    return track_ball(path, color, ref_area=blob_area_at(img, color, point), seed=(frame_index, point))


def scale_free_fit(track, edge_x, height):
    cal = Calibration(m_per_px=0.001, m_per_px_sigma=0.0, origin_px=(edge_x, height), click_sigma_px=1.0)
    x, y = cal.to_world(track.x_px, track.y_px)
    direction = travel_direction(x)
    return direction, fit_flight(track.t, direction * x, y, 0.001, 0.0, 0.001, ball_radius_from_area(track.area_px, 0.001))


def test_which_lands_first_follows_each_ball_without_swapping():
    dropped = tracker_clip("WhichLandsFirst.mp4", 7, (255, 82))
    launched = tracker_clip("WhichLandsFirst.mp4", 7, (172, 82))
    assert np.nanmax(np.abs(dropped.x_px - 255)) < 3  # the dropped ball never moves sideways
    xs = launched.x_px[launched.found]
    assert len(xs) >= 12 and np.all(np.diff(xs) < 0)  # the launched ball only ever moves left


def test_which_lands_first_launch_is_horizontal_and_right_to_left():
    track = tracker_clip("WhichLandsFirst.mp4", 7, (172, 82))
    direction, f = scale_free_fit(track, edge_x=262, height=240)
    assert direction == -1
    assert f.n_points >= 10 and f.residual_rms_px < 0.5
    angle = np.degrees(np.arctan2(f.launch_vy.value, f.v0.value))
    assert abs(angle) < 5  # a horizontal launch, as the demonstration intends
    assert abs(f.x_accel.value / f.g.value) < 0.05


def test_ball_toss_out_white_ball_in_front_of_a_white_striped_rod():
    track = tracker_clip("BallTossOut.mp4", 16, (263, 99))
    assert track.found[9:30].sum() >= 19  # the whole arc
    assert not track.found[:9].any()  # never the rod while the ball is still in the hand
    _, f = scale_free_fit(track, edge_x=70, height=480)
    assert f.residual_rms_px < 1.5
    assert 50 < np.degrees(np.arctan2(f.launch_vy.value, f.v0.value)) < 70  # tossed upwards


def test_serc_shiny_floor_reflection_is_not_followed_into_the_flight():
    """Tracking seeded at the click follows the reflection through the bounce;
    the fit must still use only frames 5-42."""
    if not SERC.exists():
        pytest.skip("video not downloaded")
    point = (526.8, 269.9)
    img = frame(SERC, 20)
    color = color_from_sample(img, point)
    track = track_ball(SERC, color, ref_area=blob_area_at(img, color, point), seed=(20, point))
    _, f = serc_fit(track, 0.1)
    assert f.frames_used[0] == 5 and f.frames_used[-1] == 42
    assert f.residual_rms_px < 1.5


def test_serc_ball_as_the_ruler_agrees_with_the_posts():
    """The clip's real tennis ball (6.7 cm) gives a scale consistent with the posts, and a g within its uncertainty."""
    if not SERC.exists():
        pytest.skip("video not downloaded")
    point = (794, 307)
    img = frame(SERC, 31)
    color = color_from_sample(img, point)
    track = track_ball(SERC, color, ref_area=blob_area_at(img, color, point), seed=(31, point))
    size, size_sigma = ball_diameter_px(SERC, color, track)
    posts_scale = 2.7 / (915.5 - 433.5)
    assert 0.067 / size == pytest.approx(posts_scale, rel=0.12)

    origin = origin_below_edge((150.0, 608.0), (433.0, 608.0))
    cal = Calibration.from_ball(size, size_sigma, 0.067, origin)
    x, y = cal.to_world(track.x_px, track.y_px)
    f = fit_flight(track.t, x, y, cal.m_per_px, cal.scale_rel_sigma, cal.m_per_px, 0.0335)
    assert f.frames_used[0] == 5 and f.frames_used[-1] == 42
    assert abs(f.g.value - 9.81) < 2 * f.g.sigma


def test_red_ball_is_followed_past_the_hands_in_a_slowed_down_clip():
    """Real footage, slowed 10x with repeated frames, with a reddish arm and hands in shot."""
    path = SAMPLES / "commons_rhetos" / "zeitsymmetrie.webm"
    if not path.exists():
        pytest.skip("video not downloaded (see samples/internet/README.md)")
    point = (758, 347)
    img = frame(path, 1700)
    color = color_from_sample(img, point)
    track = track_ball(path, color, ref_area=blob_area_at(img, color, point), roi=(180, 0, 780, 1080), seed=(1700, point))
    # Each original frame, in flight, above the hands: a clean arc up and down.
    ys = []
    for i in range(1400, 1800):
        if track.found[i] and track.y_px[i] < 780 and (not ys or abs(track.y_px[i] - ys[-1]) > 1.5):
            ys.append(track.y_px[i])
    assert len(ys) >= 12
    top = int(np.argmin(ys))
    assert 3 < top < len(ys) - 3
    assert np.all(np.diff(ys[: top + 1]) < 0) and np.all(np.diff(ys[top:]) > 0)
    assert np.std(np.diff(ys, 2)) < 4  # constant acceleration, in pixels per frame squared


# --- A real horizontal launch, with the author's own Tracker analysis to compare against ---


def test_real_horizontal_launch_through_the_whole_pipeline(tmp_path, monkeypatch):
    """A steel ball launched horizontally, filmed at 400 fps (the file says 25)."""
    path = SAMPLES / "shpigler_cart" / "cart.mp4"
    if not path.exists():
        pytest.skip("video not downloaded (see samples/internet/README.md)")
    monkeypatch.setattr(videos, "UPLOAD_DIR", tmp_path)
    video_id = "c" * 32
    shutil.copy(path, tmp_path / f"{video_id}.mp4")
    pt = lambda x, y: {"x": x, "y": y}  # noqa: E731
    body = dict(
        frame_index=120,
        ball=pt(832, 187),
        table_edge=pt(415, 65),
        floor=pt(1000, 360),
        ruler_a=pt(393.72, 400),  # the author's 0.6 m calibration stick
        ruler_b=pt(1314.41, 400),
        ruler_length_m=0.6,
        ruler_sigma_m=0.001,
        capture_fps=400,
    )
    r = TestClient(api.app).post(f"/api/videos/{video_id}/measure", json=body)
    assert r.status_code == 200, r.text
    fit = r.json()["fit"]
    assert fit is not None
    # The flight, from just after the launch to just before the target cart.
    assert fit["frames_used"][0] <= 72 and fit["frames_used"][-1] >= 130
    assert fit["residual_rms_px"] < 1.5
    assert abs(fit["g"]["value"] - 9.81) < 2 * fit["g"]["sigma"]
    assert fit["g"]["sigma"] < 0.6  # and the result means something
    # The author's Tracker analysis of this clip: v0 = 1.896 m/s.
    assert fit["v0"]["value"] == pytest.approx(1.896, rel=0.04)
    assert fit["table_height_m"]["value"] == pytest.approx(0.19, abs=0.02)
    assert abs(fit["launch_vy"]["value"]) < 3 * fit["launch_vy"]["sigma"]  # launched horizontally


@pytest.mark.parametrize(
    "clip, truth",
    [
        ("serc_tennis/video_clip_tennis_ball.v3.mov", lambda i: (24.4 * (i - 5) + 164.5, None)),
        ("shpigler_cart/cart.mp4", lambda i: (7.3 * (i - 90) + 612, None)),
    ],
    ids=["tennis", "steel-ball"],
)
def test_finder_points_at_the_ball_on_real_footage(clip, truth):
    from tracking import find_moving_ball

    path = SAMPLES / clip
    if not path.exists():
        pytest.skip("video not downloaded")
    found = find_moving_ball(path)
    if clip.startswith("serc"):
        assert found is not None
    # It may suggest nothing (a shiny ball breaks up into patches), but never the wrong thing.
    if found is not None:
        assert found[1] == pytest.approx(truth(found[0])[0], abs=25)
