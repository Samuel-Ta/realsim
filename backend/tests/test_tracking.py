"""Tracking on hand-drawn frames (no video needed)."""

import math

import cv2
import numpy as np
import pytest

from tracking import MOTION_ONLY, PRESETS, ColorRange, blob_area_at, color_from_sample, color_mask, find_ball, static_background, track_ball


def frame_with(*circles, size=(240, 320)):
    """Grey frame with filled circles: (x, y, r, bgr)."""
    img = np.full((*size, 3), 190, np.uint8)
    for x, y, r, bgr in circles:
        cv2.circle(img, (x, y), r, bgr, -1)
    return img


ORANGE = (0, 130, 255)


def test_finds_orange_ball_centre():
    hit = find_ball(color_mask(frame_with((120, 80, 10, ORANGE)), PRESETS["orange"]))
    assert hit is not None
    x, y, area = hit
    assert (x, y) == pytest.approx((120, 80), abs=0.2)
    assert area == pytest.approx(np.pi * 10**2, rel=0.1)


def test_no_ball_returns_none():
    assert find_ball(color_mask(frame_with(), PRESETS["orange"])) is None


def test_ignores_other_colours():
    img = frame_with((60, 60, 12, (255, 0, 0)), (200, 150, 8, ORANGE))  # big blue, small orange
    x, y, _ = find_ball(color_mask(img, PRESETS["orange"]))
    assert (x, y) == pytest.approx((200, 150), abs=0.2)


def test_largest_blob_wins_over_specks():
    img = frame_with((50, 50, 3, ORANGE), (250, 180, 9, ORANGE))
    x, y, _ = find_ball(color_mask(img, PRESETS["orange"]))
    assert (x, y) == pytest.approx((250, 180), abs=0.2)


def test_specks_below_min_area_are_ignored():
    img = frame_with((50, 50, 2, ORANGE))
    assert find_ball(color_mask(img, PRESETS["orange"]), min_area=40) is None


def test_red_hue_wraps_around_zero():
    # Pure red sits at hue 0; a slightly purple red at hue ~175. Both must match.
    for bgr in [(0, 0, 230), (40, 0, 230)]:
        hit = find_ball(color_mask(frame_with((100, 100, 10, bgr)), PRESETS["red"]))
        assert hit is not None, bgr
        assert hit[:2] == pytest.approx((100, 100), abs=0.3)


def test_custom_range():
    green = ColorRange((40, 80, 60), (85, 255, 255))
    hit = find_ball(color_mask(frame_with((70, 90, 10, (40, 200, 40))), green))
    assert hit[:2] == pytest.approx((70, 90), abs=0.2)


def test_color_from_sample_matches_clicked_ball():
    img = frame_with((120, 80, 10, ORANGE), (40, 40, 10, (255, 0, 0)))
    color = color_from_sample(img, (120, 80))
    x, y, _ = find_ball(color_mask(img, color))
    assert (x, y) == pytest.approx((120, 80), abs=0.2)


def test_color_from_sample_red_wraps():
    img = frame_with((100, 100, 10, (20, 0, 230)))
    color = color_from_sample(img, (100, 100))
    assert find_ball(color_mask(img, color))[:2] == pytest.approx((100, 100), abs=0.3)


def test_color_from_sample_dark_grey_spot_means_motion_only():
    assert color_from_sample(frame_with((50, 50, 10, (90, 90, 90))), (50, 50)) == MOTION_ONLY


def test_grey_ball_is_tracked_by_motion_alone(tmp_path):
    """A dull grey ball, no colour to go on, with a static dark table and ruler in the shot."""
    import synthetic
    from synthetic import SceneConfig, generate

    old = synthetic.BALL_BGR
    synthetic.BALL_BGR = (80, 80, 80)
    try:
        truth = generate(SceneConfig(noise_sigma=4, blur=0.3), tmp_path / "g.mp4")
    finally:
        synthetic.BALL_BGR = old
    k = len(truth.frames) // 3
    point = (truth.frames[k]["x_px"], truth.frames[k]["y_px"])
    cap = cv2.VideoCapture(str(tmp_path / "g.mp4"))
    cap.set(cv2.CAP_PROP_POS_FRAMES, k)
    _, frame = cap.read()
    cap.release()
    color = color_from_sample(frame, point)
    assert color == MOTION_ONLY
    background = static_background(tmp_path / "g.mp4")
    ref = blob_area_at(frame, color, point, background)
    assert ref < 3 * math.pi * (0.02 * truth.px_per_m) ** 2  # the ball, not the whole picture
    track = track_ball(tmp_path / "g.mp4", color, background=background, ref_area=ref, seed=(k, point))
    flight = [i for i, f in enumerate(truth.frames) if f["phase"] == "flight"]
    err = np.hypot(track.x_px[flight] - [truth.frames[i]["x_px"] for i in flight], track.y_px[flight] - [truth.frames[i]["y_px"] for i in flight])
    assert track.found[flight].mean() > 0.9
    assert np.nanmax(err) < 3


def test_color_from_sample_light_spot_means_brightness_mode():
    c = color_from_sample(frame_with(), (50, 50))  # light grey: could be a white ball
    assert c.lower[0] == 0 and c.upper[0] == 179 and c.lower[1] == 0


def test_specks_are_not_the_ball():
    from tracking import reject_specks

    area = np.array([0, 18, 90, 85, 100, 95, 20, 0, 88], float)
    x = np.where(area > 0, np.arange(9.0), np.nan)
    y = x.copy()
    assert reject_specks(x, y, area) == 2
    assert np.isnan(x[[1, 6]]).all() and not np.isnan(x[[2, 3, 4, 5, 8]]).any()
    assert area[1] == area[6] == 0


def test_static_objects_of_the_ball_colour_are_ignored(tmp_path):
    """A fixed orange patch bigger than the ball (a post, a sticker) must not be tracked."""
    from synthetic import SceneConfig, generate

    cfg = SceneConfig(noise_sigma=4)
    truth = generate(cfg, tmp_path / "v.mp4")
    cap = cv2.VideoCapture(str(tmp_path / "v.mp4"))
    out = cv2.VideoWriter(str(tmp_path / "p.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), cfg.fps, (cfg.width, cfg.height))
    while True:
        ok, f = cap.read()
        if not ok:
            break
        cv2.rectangle(f, (880, 40), (930, 120), (0, 130, 255), -1)  # same colour as the ball, never moves
        out.write(f)
    cap.release()
    out.release()

    with_motion = track_ball(tmp_path / "p.mp4")
    without = track_ball(tmp_path / "p.mp4", use_motion=False)
    tx = np.array([f["x_px"] for f in truth.frames])
    assert np.nanmax(np.abs(with_motion.x_px - tx)) < 2  # always the ball
    assert np.nanmax(np.abs(without.x_px - tx)) > 100  # the patch wins without the motion check


def test_white_ball_is_tracked_by_brightness(tmp_path):
    """A white ball (ping-pong, golf) in front of a white ruler: only the moving one counts."""
    import synthetic
    from synthetic import SceneConfig, generate

    old = synthetic.BALL_BGR
    synthetic.BALL_BGR = (245, 245, 245)
    try:
        truth = generate(SceneConfig(noise_sigma=4, blur=0.3), tmp_path / "w.mp4")
    finally:
        synthetic.BALL_BGR = old
    k = len(truth.frames) // 3
    cap = cv2.VideoCapture(str(tmp_path / "w.mp4"))
    cap.set(cv2.CAP_PROP_POS_FRAMES, k)
    _, frame = cap.read()
    cap.release()
    color = color_from_sample(frame, (truth.frames[k]["x_px"], truth.frames[k]["y_px"]))
    assert color.lower[1] == 0  # brightness mode: any hue, low saturation
    track = track_ball(tmp_path / "w.mp4", color)
    tx = np.array([f["x_px"] for f in truth.frames])
    ty = np.array([f["y_px"] for f in truth.frames])
    err = np.hypot(track.x_px - tx, track.y_px - ty)
    assert track.found.mean() > 0.9
    assert np.nanmax(err) < 2  # never the (static, white) ruler


def test_follows_the_clicked_ball_when_two_are_moving(tmp_path):
    """A second ball of the same colour and size moves elsewhere in the shot."""
    from synthetic import BALL_BGR, SceneConfig, generate

    cfg = SceneConfig(noise_sigma=4, blur=0.3)
    truth = generate(cfg, tmp_path / "v.mp4")
    r = int(round(cfg.ball_radius * truth.px_per_m))
    n = len(truth.frames)
    other = [(40.0, 60.0 + 400.0 * i / n) for i in range(n)]  # falls down the left edge
    cap = cv2.VideoCapture(str(tmp_path / "v.mp4"))
    out = cv2.VideoWriter(str(tmp_path / "two.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), cfg.fps, (cfg.width, cfg.height))
    for i in range(n):
        ok, f = cap.read()
        cv2.circle(f, (int(other[i][0]), int(other[i][1])), r, BALL_BGR, -1, cv2.LINE_AA)
        out.write(f)
    cap.release()
    out.release()

    k = n // 3
    cap = cv2.VideoCapture(str(tmp_path / "two.mp4"))
    cap.set(cv2.CAP_PROP_POS_FRAMES, k)
    _, frame = cap.read()
    cap.release()
    for target, path in (
        ((truth.frames[k]["x_px"], truth.frames[k]["y_px"]), [(f["x_px"], f["y_px"]) for f in truth.frames]),
        (other[k], other),
    ):
        color = color_from_sample(frame, target)
        track = track_ball(tmp_path / "two.mp4", color, ref_area=blob_area_at(frame, color, target), seed=(k, target))
        expected = np.array(path)
        err = np.hypot(track.x_px - expected[:, 0], track.y_px - expected[:, 1])
        assert track.found.mean() > 0.9
        assert np.nanmax(err) < 3  # never jumps to the other ball


def test_link_from_seed_needs_a_candidate_near_the_click():
    from tracking import link_from_seed

    frames = [[(100.0, 100.0, 50.0)], [(110.0, 105.0, 50.0)]]
    assert link_from_seed(frames, 0, (400.0, 400.0), 4.0) is None
    linked = link_from_seed(frames, 0, (101.0, 99.0), 4.0)
    assert linked == [(100.0, 100.0, 50.0), (110.0, 105.0, 50.0)]


def test_link_follows_a_fast_ball_through_repeated_frames():
    """A slowed-down video repeats each frame: speed must come from different positions."""
    from tracking import link_from_seed

    frames = []
    for step in range(6):
        for _ in range(5):
            frames.append([(100.0 + 40 * step, 300.0, 50.0), (900.0, 100.0, 50.0)])
    linked = link_from_seed(frames, 0, (100.0, 300.0), 4.0)
    assert all(b is not None and b[0] < 500 for b in linked)
    assert linked[-1][0] == 300.0


def test_shiny_ball_is_tracked_by_motion_and_matte_white_by_brightness():
    from tracking import choose_tracking

    # A disc on a dark background. Matte: bright all over. Shiny: only a small highlight is bright.
    background = np.full((240, 320), 60, np.uint8)
    matte = np.full((240, 320, 3), 60, np.uint8)
    cv2.circle(matte, (100, 100), 15, (235, 235, 235), -1)
    shiny = np.full((240, 320, 3), 60, np.uint8)
    cv2.circle(shiny, (100, 100), 15, (130, 130, 130), -1)
    cv2.circle(shiny, (100, 100), 5, (250, 250, 250), -1)
    for frame, expected_motion in ((matte, False), (shiny, True)):
        color = color_from_sample(frame, (100, 100))
        assert color != MOTION_ONLY  # both look pale at the click
        assert (choose_tracking(frame, color, (100, 100), background) == MOTION_ONLY) is expected_motion
