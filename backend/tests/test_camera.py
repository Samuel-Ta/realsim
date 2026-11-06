"""The virtual side-on view, on exact geometry (no video)."""

import math

import numpy as np
import pytest

from camera import LEVEL, PlaneTilt, SideOnView, estimate_tilt

W, H = 960, 540


def true_view(yaw_deg=0.0, pitch_deg=0.0, focal=0.8 * W):
    """A plane seen by a turned camera: side-on pixels -> real pixels, and the true (p, q)."""
    y, p = math.radians(yaw_deg), math.radians(pitch_deg)
    Ry = np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]])
    Rx = np.array([[1, 0, 0], [0, math.cos(p), -math.sin(p)], [0, math.sin(p), math.cos(p)]])
    K = np.array([[focal, 0, W / 2], [0, focal, H / 2], [0, 0, 1.0]])
    M = K @ Rx @ Ry @ np.linalg.inv(K)
    # (p, q) live in centred coordinates divided by the width.
    C = np.array([[W, 0, W / 2], [0, W, H / 2], [0, 0, 1.0]])
    Mi = np.linalg.inv(C) @ np.linalg.inv(M) @ C
    return M, (Mi[2, 0] / Mi[2, 2], Mi[2, 1] / Mi[2, 2])


def flight(M, r_px=14.0, noise=0.0, seed=0):
    rng = np.random.default_rng(seed)
    t = np.arange(24) / 60.0
    side_u = 300 + 340 * t * 1.5
    side_v = 150 + 340 * 0.5 * 9.81 * t**2
    pts = M @ np.vstack([side_u, side_v, np.ones_like(t)])
    u, v = pts[0] / pts[2], pts[1] / pts[2]
    d = 2 * r_px * (M[2, 2] / pts[2])  # size ~ 1/depth
    return t, u + rng.normal(0, noise, 24), v + rng.normal(0, noise, 24), d * (1 + rng.normal(0, 0.03 if noise else 0, 24)), side_u, side_v


@pytest.mark.parametrize("yaw, pitch", [(15, 0), (0, 20), (-20, 10)])
def test_finds_the_tilt_from_path_and_size(yaw, pitch):
    M, (p, q) = true_view(yaw, pitch)
    t, u, v, d, *_ = flight(M)
    tilt = estimate_tilt(t, u, v, W, H, u, v, d)
    assert tilt.p == pytest.approx(p, abs=0.03)
    assert tilt.q == pytest.approx(q, abs=0.03)


def test_side_on_view_restores_straight_uniform_motion():
    M, (p, q) = true_view(25, 15)
    t, u, v, _, side_u, side_v = flight(M)
    view = SideOnView.from_pq(p, q, W, H)
    ur, vr = view.apply(u, v)
    # Up to a similarity, the view is the original side-on picture: quadratic in time again.
    a = np.polyfit(t, ur, 2)
    b = np.polyfit(t, vr, 2)
    residual = max(np.abs(np.polyval(a, t) - ur).max(), np.abs(np.polyval(b, t) - vr).max())
    assert residual < 0.05  # pixels: back to exact parabola-in-time


def test_noise_free_level_view_finds_no_tilt():
    M, _ = true_view()
    t, u, v, d, *_ = flight(M)
    tilt = estimate_tilt(t, u, v, W, H, u, v, d)
    assert abs(tilt.p) < 0.01 and abs(tilt.q) < 0.01


def test_tilt_detection_needs_clear_evidence():
    assert not PlaneTilt(0.1, 0.0, 0.1, 0.05).detected
    assert PlaneTilt(0.4, 0.0, 0.1, 0.05).detected
    assert PlaneTilt(0.0, -0.3, 0.1, 0.05).detected
    assert LEVEL.degrees == 0


def test_too_few_frames_gives_no_estimate():
    a = np.arange(5.0)
    assert estimate_tilt(a, a, a, W, H, a, a, a) is None


def test_level_view_changes_nothing():
    view = SideOnView.from_pq(0.0, 0.0, W, H)
    u, v = view.apply(np.array([100.0, 500.0]), np.array([50.0, 400.0]))
    assert u == pytest.approx([100.0, 500.0]) and v == pytest.approx([50.0, 400.0])
    assert view.size_in_view(np.array([20.0]), np.array([100.0]), np.array([50.0])) == pytest.approx([20.0])


def test_merged_frames_do_not_spoil_the_estimate():
    """A launcher merged with the ball makes its size read double for a few frames."""
    M, (p, q) = true_view(15, 0)
    t, u, v, d, *_ = flight(M)
    d = d.copy()
    d[:3] *= 2.2
    tilt = estimate_tilt(t, u, v, W, H, u, v, d)
    assert tilt.p == pytest.approx(p, abs=0.05)


def test_the_angle_stays_physically_sensible():
    t = np.arange(24) / 60.0
    rng = np.random.default_rng(1)
    u = 300 + 400 * t + rng.normal(0, 25, 24)  # hopeless noise
    v = 150 + 1000 * t**2 + rng.normal(0, 25, 24)
    tilt = estimate_tilt(t, u, v, W, H, u, v, np.full(24, 25.0) * (1 + rng.normal(0, 0.2, 24)))
    assert tilt.degrees < 46  # 0.9 on both axes is the limit
