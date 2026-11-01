"""End-to-end measurement check on synthetic videos with known motion.

generate -> track -> calibrate from marked points -> metres. Every recovered
position must agree with the truth within the uncertainty the pipeline
reports. This is the main evidence that RealSim's measurements can be trusted.
"""

import math

import numpy as np
import pytest

from calibration import Calibration, origin_below_edge
from synthetic import SceneConfig, generate
from tracking import track_ball

TRACKING_SIGMA_PX = 0.5  # per axis; measured tracking error is ~0.3 px RMS


def run(tmp_path, cfg: SceneConfig, click_sigma_px: float = 0.0, seed: int = 1):
    truth = generate(cfg, tmp_path / "v.mp4")
    track = track_ball(tmp_path / "v.mp4")

    # Simulate a student marking points: true positions + click error.
    rng = np.random.default_rng(seed)

    def click(p):
        return (p[0] + rng.normal(0, click_sigma_px), p[1] + rng.normal(0, click_sigma_px))

    a, b = truth.ruler_px
    edge, floor = click(truth.table_edge_px), click(truth.origin_px)
    cal = Calibration.from_ruler(
        click(a), click(b), cfg.ruler_length, origin_below_edge(edge, floor), click_sigma_px=max(click_sigma_px, 0.5)
    )
    return truth, track, cal, edge, floor


def frames_of(truth, phase=None):
    keep = [f for f in truth.frames if phase is None or f["phase"] == phase]
    return keep, np.array([truth.frames.index(f) for f in keep])


@pytest.mark.parametrize(
    "cfg",
    [
        SceneConfig(),
        SceneConfig(noise_sigma=6, blur=0.6, seed=3),
        SceneConfig(v0=0.9, h=0.75, fps=120, noise_sigma=4, blur=0.3, launch_phase=0.8),
        SceneConfig(v0=2.2, h=1.0, fps=30, width=1280, height=720, noise_sigma=5, blur=0.5),
    ],
    ids=["clean", "noisy-blurred", "slow-120fps", "fast-30fps-720p"],
)
def test_tracking_matches_truth_in_pixels(tmp_path, cfg):
    truth, track, _, _, _ = run(tmp_path, cfg)
    assert len(track.t) == len(truth.frames)
    assert track.found.all()
    tx = np.array([f["x_px"] for f in truth.frames])
    ty = np.array([f["y_px"] for f in truth.frames])
    err = np.hypot(track.x_px - tx, track.y_px - ty)
    assert np.sqrt(np.mean(err**2)) < TRACKING_SIGMA_PX
    assert err.max() < 3 * TRACKING_SIGMA_PX


def test_timestamps_follow_frame_rate(tmp_path):
    truth, track, _, _, _ = run(tmp_path, SceneConfig(fps=60))
    assert track.fps == pytest.approx(60)
    np.testing.assert_allclose(track.t, [f["t"] for f in truth.frames], atol=1e-9)


@pytest.mark.parametrize("click_sigma_px, seed", [(0.0, 1), (1.0, 2), (1.0, 3), (2.0, 4)])
def test_world_positions_within_reported_uncertainty(tmp_path, click_sigma_px, seed):
    cfg = SceneConfig(noise_sigma=5, blur=0.5, seed=seed)
    truth, track, cal, _, _ = run(tmp_path, cfg, click_sigma_px, seed)
    x, y = cal.to_world(track.x_px, track.y_px)
    tx = np.array([f["x_m"] for f in truth.frames])
    ty = np.array([f["y_m"] for f in truth.frames])

    # 1-sigma per point: scale error grows with distance from the origin; the
    # origin itself carries click error; plus the tracking error.
    s, rel = cal.m_per_px, cal.scale_rel_sigma
    base = math.hypot(cal.click_sigma_px * s, TRACKING_SIGMA_PX * s)
    sx = np.hypot(np.abs(tx) * rel, base)
    sy = np.hypot(np.abs(ty) * rel, base)
    assert np.all(np.abs(x - tx) < 3 * sx)
    assert np.all(np.abs(y - ty) < 3 * sy)
    if click_sigma_px == 0:
        assert np.max(np.hypot(x - tx, y - ty)) < 0.002  # under 2 mm with perfect marks


def test_measured_table_height_from_marks(tmp_path):
    cfg = SceneConfig(h=0.80, noise_sigma=4)
    _, _, cal, edge, floor = run(tmp_path, cfg, click_sigma_px=1.0, seed=7)
    h, sigma = cal.length_m(edge, (edge[0], floor[1]))
    assert 0 < sigma < 0.01
    assert abs(h - cfg.h) < 3 * sigma


def test_flight_follows_the_projectile_equations(tmp_path):
    """Sanity check of the measured data shape (fitting itself is milestone 3):
    in flight, x is linear in t and y is quadratic with curvature -g/2."""
    cfg = SceneConfig(g=9.81, v0=1.5, noise_sigma=4, blur=0.4)
    truth, track, cal, _, _ = run(tmp_path, cfg)
    _, idx = frames_of(truth, "flight")
    x, y = cal.to_world(track.x_px[idx], track.y_px[idx])
    t = track.t[idx]
    vx = np.polyfit(t, x, 1)[0]
    curvature = np.polyfit(t, y, 2)[0]
    assert vx == pytest.approx(cfg.v0, rel=0.01)
    assert -2 * curvature == pytest.approx(cfg.g, rel=0.02)
