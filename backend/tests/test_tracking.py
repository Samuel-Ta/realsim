"""Tracking on hand-drawn frames (no video needed)."""

import cv2
import numpy as np
import pytest

from tracking import PRESETS, ColorRange, color_from_sample, color_mask, find_ball, track_ball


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


def test_color_from_sample_rejects_grey_spot():
    with pytest.raises(ValueError, match="coloured"):
        color_from_sample(frame_with(), (50, 50))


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
