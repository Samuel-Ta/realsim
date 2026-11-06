"""End-to-end measurement check on synthetic videos with known motion.

generate -> track -> calibrate from marked points -> metres. Every recovered
position must agree with the truth within the uncertainty the pipeline
reports. This is the main evidence that RealSim's measurements can be trusted.
"""

import math

import cv2
import numpy as np
import pytest

from analysis import ball_radius_from_area, fit_flight
from calibration import Calibration, origin_below_edge
from synthetic import SceneConfig, generate
from tracking import ball_diameter_px, blob_area_at, color_from_sample, track_ball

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


def measure_and_fit(tmp_path, cfg, click_sigma_px=1.0, seed=1, ruler_length=None):
    truth, track, cal, _, _ = run(tmp_path, cfg, click_sigma_px, seed)
    if ruler_length is not None:  # the student types a wrong ruler length
        cal = Calibration.from_ruler(*truth.ruler_px, ruler_length, cal.origin_px, click_sigma_px=cal.click_sigma_px)
    x, y = cal.to_world(track.x_px, track.y_px)
    r = ball_radius_from_area(track.area_px, cal.m_per_px)
    return truth, fit_flight(track.t, x, y, cal.m_per_px, cal.scale_rel_sigma, cal.click_sigma_px * cal.m_per_px, r)


@pytest.mark.parametrize(
    "cfg, seed",
    [
        (SceneConfig(noise_sigma=4, blur=0.4), 1),
        (SceneConfig(noise_sigma=6, blur=0.6, seed=3), 2),
        (SceneConfig(v0=0.9, h=0.75, fps=120, noise_sigma=4, blur=0.3, launch_phase=0.8), 3),
        (SceneConfig(v0=2.2, h=1.0, fps=30, width=1280, height=720, noise_sigma=5, blur=0.5), 4),
        (SceneConfig(g=1.62, v0=0.8, h=0.5, fps=30, noise_sigma=4), 5),  # Moon
    ],
    ids=["60fps", "noisy-blurred", "slow-120fps", "fast-30fps-720p", "moon-g"],
)
def test_fit_recovers_g_and_v0_within_reported_uncertainty(tmp_path, cfg, seed):
    """The main proof: video -> tracking -> calibration -> fit recovers the
    known g, v0, launch height and landing point within 3 reported sigma."""
    truth, f = measure_and_fit(tmp_path, cfg, seed=seed)
    _, idx = frames_of(truth, "flight")
    assert set(f.frames_used) <= set(idx.tolist())  # never fits table or floor frames
    assert f.n_points >= len(idx) - 2
    expected = {
        "g": cfg.g,
        "v0": cfg.v0,
        "launch_height": cfg.h + cfg.ball_radius,
        "landing_x": cfg.v0 * math.sqrt(2 * cfg.h / cfg.g),
        "launch_vy": 0.0,
        "x_accel": 0.0,
    }
    for name, true in expected.items():
        e = getattr(f, name)
        assert abs(e.value - true) < 3 * e.sigma, (name, e.value, e.sigma, true)
    assert f.g.sigma / cfg.g < 0.03  # and the uncertainty is useful, not padded
    assert f.ball_radius_m == pytest.approx(cfg.ball_radius, rel=0.15)
    assert f.residual_rms_px < 0.5


def test_wrong_ruler_length_shifts_g_outside_its_uncertainty(tmp_path):
    """A 3% calibration mistake is a systematic error the error bars can't
    know about; it must show up as a clear disagreement with the true g."""
    cfg = SceneConfig(noise_sigma=4, blur=0.4)
    _, f = measure_and_fit(tmp_path, cfg, click_sigma_px=0.5, ruler_length=cfg.ruler_length * 1.03)
    assert f.g.value == pytest.approx(cfg.g * 1.03, rel=0.01)
    assert abs(f.g.value - cfg.g) > 3 * f.g.sigma


@pytest.mark.parametrize(
    "cfg",
    [
        SceneConfig(noise_sigma=4, blur=0.4),
        SceneConfig(noise_sigma=6, blur=0.8, seed=3),
        SceneConfig(ball_radius=0.0335, noise_sigma=5, blur=0.5, seed=4),  # a tennis ball
        SceneConfig(ball_radius=0.012, noise_sigma=5, blur=0.5, seed=5),  # small in the frame
        SceneConfig(v0=2.2, h=1.0, fps=30, width=1280, height=720, noise_sigma=5, blur=0.5, seed=6),
    ],
    ids=["60fps", "heavy-blur", "tennis-ball", "small-ball", "fast-30fps-720p"],
)
def test_ball_as_the_ruler_recovers_g_and_v0(tmp_path, cfg):
    """No ruler: the scale comes from the ball's known size, and its uncertainty says so."""
    truth = generate(cfg, tmp_path / "v.mp4")
    k = len(truth.frames) // 3
    point = (truth.frames[k]["x_px"], truth.frames[k]["y_px"])
    cap = cv2.VideoCapture(str(tmp_path / "v.mp4"))
    cap.set(cv2.CAP_PROP_POS_FRAMES, k)
    _, frame = cap.read()
    cap.release()
    color = color_from_sample(frame, point)
    track = track_ball(tmp_path / "v.mp4", color, ref_area=blob_area_at(frame, color, point), seed=(k, point))
    size, size_sigma = ball_diameter_px(tmp_path / "v.mp4", color, track)
    true_px = 2 * cfg.ball_radius * truth.px_per_m
    assert size == pytest.approx(true_px, rel=0.12)

    cal = Calibration.from_ball(size, size_sigma, 2 * cfg.ball_radius, origin_below_edge(truth.table_edge_px, truth.origin_px))
    assert 0.03 < cal.scale_rel_sigma < 0.12  # honest: much wider than a ruler's, and not useless
    x, y = cal.to_world(track.x_px, track.y_px)
    f = fit_flight(track.t, x, y, cal.m_per_px, cal.scale_rel_sigma, cal.m_per_px, cfg.ball_radius)
    assert abs(f.g.value - cfg.g) < 2.5 * f.g.sigma
    assert abs(f.v0.value - cfg.v0) < 2.5 * f.v0.sigma
