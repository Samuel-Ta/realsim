"""Flight segmentation, fitting and trial combination on synthetic point data.

Video round trips (generate -> track -> calibrate -> fit) are in
test_measurement.py; these tests use arrays so they can run many seeds fast.
"""

import math

import numpy as np
import pytest

from analysis import AnalysisError, Estimate, ball_radius_from_area, combine_trials, fit_flight, flight_indices

G, V0, H, R = 9.81, 1.5, 0.80, 0.02


def path(fps=60.0, noise=0.0005, seed=0, bounce=False, pre=0.15, post=0.15, phase=0.4):
    """Ball-centre path in metres: rolling on the table, flight, then floor (or a bounce)."""
    rng = np.random.default_rng(seed)
    t_f = math.sqrt(2 * H / G)
    t = (np.arange(int((pre + t_f + post) * fps)) + phase) / fps
    tau = t - pre
    x = V0 * tau
    y = np.where(tau < 0, H + R, H + R - 0.5 * G * tau**2)
    after = tau > t_f
    if bounce:
        tb = tau[after] - t_f
        vb = 0.5 * G * t_f  # bounces up at half the impact speed
        y[after] = R + vb * tb - 0.5 * G * tb**2
    else:
        y[after] = R
    x = x + rng.normal(0, noise, len(t))
    y = y + rng.normal(0, noise, len(t))
    return t, x, y, (tau >= 0) & (tau <= t_f)


def fit(t, x, y, scale_rel=0.0, origin=0.0):
    return fit_flight(t, x, y, m_per_px=0.002, scale_rel_sigma=scale_rel, origin_sigma_m=origin, ball_radius_m=R)


def test_estimate_budget_adds_in_quadrature():
    e = Estimate.from_budget(9.8, fit=0.03, calibration=0.04)
    assert e.sigma == pytest.approx(0.05)
    assert e.budget == {"fit": 0.03, "calibration": 0.04}


def test_segmentation_keeps_only_free_flight():
    t, x, y, in_flight = path(noise=0)
    idx = flight_indices(x, y, R)
    # Every selected frame is in flight; frames near the floor (within R/2) may be dropped.
    assert in_flight[idx].all()
    assert idx[0] == np.flatnonzero(in_flight)[0]
    assert len(idx) >= in_flight.sum() - 2


def test_segmentation_stops_at_first_bounce():
    t, x, y, in_flight = path(noise=0, bounce=True, post=0.3)
    idx = flight_indices(x, y, R)
    assert in_flight[idx].all()
    assert idx[-1] < np.flatnonzero(~in_flight & (t > 0.3))[0]


def test_segmentation_when_ball_leaves_the_view_falling():
    t, x, y, in_flight = path(noise=0)
    last = np.flatnonzero(in_flight)[-6]
    x, y = x.copy(), y.copy()
    x[last + 1 :] = np.nan
    y[last + 1 :] = np.nan
    idx = flight_indices(x, y, R)
    assert idx[-1] == last  # nothing dropped: no floor was seen


def test_segmentation_skips_missing_frames():
    t, x, y, in_flight = path(noise=0)
    gap = np.flatnonzero(in_flight)[5]
    x[gap] = y[gap] = np.nan
    idx = flight_indices(x, y, R)
    assert gap not in idx and len(idx) >= in_flight.sum() - 3


def test_no_frames_past_edge_is_an_error():
    t, x, y, _ = path()
    with pytest.raises(AnalysisError, match="table edge"):
        flight_indices(x - 5.0, y, R)


def test_too_few_flight_frames_is_an_error():
    t, x, y, _ = path(fps=10)
    with pytest.raises(AnalysisError, match="frame rate"):
        fit(t, x, y)


def test_noise_free_fit_is_exact():
    t, x, y, _ = path(noise=0)
    f = fit(t, x, y)
    assert f.g.value == pytest.approx(G, rel=1e-9)
    assert f.v0.value == pytest.approx(V0, rel=1e-9)
    assert f.launch_height.value == pytest.approx(H + R, abs=1e-9)
    assert f.launch_vy.value == pytest.approx(0, abs=1e-9)
    assert f.landing_x.value == pytest.approx(V0 * math.sqrt(2 * H / G), rel=1e-9)
    assert f.x_accel.value == pytest.approx(0, abs=1e-6)
    assert f.curve_x[0] == pytest.approx(0, abs=1e-9)
    assert f.curve_y[-1] == pytest.approx(R, abs=1e-9)


def test_fit_uncertainty_is_honest():
    """Over many noisy repeats, the truth lies within 1 sigma ~68% and within
    2 sigma ~95% of the time. Too often outside: the error bars are too small;
    almost never outside: they are padded."""
    z = {k: [] for k in ("g", "v0", "launch_height", "landing_x")}
    truth = {"g": G, "v0": V0, "launch_height": H + R, "landing_x": V0 * math.sqrt(2 * H / G)}
    for seed in range(300):
        t, x, y, _ = path(noise=0.001, seed=seed)
        f = fit(t, x, y, scale_rel=0.0)
        for k in z:
            e = getattr(f, k)
            z[k].append((e.value - truth[k]) / e.sigma)
    for k, zs in z.items():
        zs = np.abs(zs)
        assert 0.60 < np.mean(zs < 1) < 0.76, k
        assert 0.90 < np.mean(zs < 2) < 0.99, k


def test_calibration_and_origin_enter_the_budget():
    t, x, y, _ = path(noise=0.0005)
    f = fit(t, x, y, scale_rel=0.01, origin=0.002)
    assert f.g.budget["calibration"] == pytest.approx(0.01 * f.g.value)
    assert f.v0.budget["calibration"] == pytest.approx(0.01 * f.v0.value)
    assert f.launch_height.budget["origin"] == pytest.approx(0.002, rel=0.1)
    assert f.launch_height.budget["calibration"] == pytest.approx(0.01 * (H + R), rel=0.1)
    for e in (f.g, f.launch_height, f.landing_x):
        assert e.sigma == pytest.approx(math.sqrt(sum(v * v for v in e.budget.values())), rel=0.1)


def test_scale_error_moves_g_and_v0_together():
    t, x, y, _ = path(noise=0)
    f = fit(t, 1.03 * x, 1.03 * y)
    assert f.g.value == pytest.approx(1.03 * G)
    assert f.v0.value == pytest.approx(1.03 * V0)


def test_outliers_are_rejected_and_reported():
    t, x, y, in_flight = path(noise=0.0005, seed=4)
    bad = np.flatnonzero(in_flight)[8]
    y[bad] += 0.05  # a 5 cm mis-detection mid-flight
    f = fit(t, x, y)
    assert f.frames_rejected == [bad]
    assert bad not in f.frames_used
    assert any("mis-detection" in n for n in f.notes)
    assert abs(f.g.value - G) < 3 * f.g.sigma


def test_camera_tilt_shows_as_horizontal_acceleration():
    t, x, y, _ = path(noise=0.0003)
    a = math.radians(3)  # camera rolled by 3 degrees
    xr, yr = x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)
    f = fit(t, xr, yr)
    assert f.x_accel.value == pytest.approx(G * math.sin(a), rel=0.1)
    assert abs(f.x_accel.value) > 5 * f.x_accel.sigma


def test_ball_radius_from_blob_area():
    r_px = 10.0
    areas = np.r_[np.full(20, math.pi * r_px**2), np.full(20, math.pi * r_px**2 * 1.6), [0, 0]]
    assert ball_radius_from_area(areas, 0.002) == pytest.approx(0.02, rel=0.01)
    assert ball_radius_from_area(np.zeros(3), 0.002) == 0


def test_combine_single_trial_says_spread_unknown():
    c = combine_trials([Estimate.from_budget(9.7, fit=0.1)])
    assert (c.value, c.sigma, c.n, c.spread) == (9.7, pytest.approx(0.1), 1, None)
    assert "Repeat" in c.note


def test_combine_consistent_trials():
    es = [Estimate.from_budget(v, fit=0.1) for v in (9.75, 9.82, 9.79, 9.86)]
    c = combine_trials(es)
    assert c.value == pytest.approx(np.mean([9.75, 9.82, 9.79, 9.86]))
    assert c.sigma == pytest.approx(0.05)  # 0.1 / sqrt(4): the scatter is smaller than that
    assert c.chi2_dof < 3 and "agree" in c.note


def test_combine_inconsistent_trials_uses_the_spread():
    es = [Estimate.from_budget(v, fit=0.01) for v in (9.2, 9.9, 9.5, 10.2)]
    c = combine_trials(es)
    assert c.sigma == pytest.approx(np.std([9.2, 9.9, 9.5, 10.2], ddof=1) / 2)
    assert c.chi2_dof > 3 and "disagree" in c.note


def test_stray_detection_far_from_the_flight_is_not_flight():
    """A stray detection past the edge, well before the throw, must not join the flight."""
    t, x, y, in_flight = path(noise=0)
    x, y = x.copy(), y.copy()
    x[0], y[0] = 0.9, 0.7  # a speck on the far side of the scene in frame 0
    idx = flight_indices(x, y, R)
    assert 0 not in idx
    assert in_flight[idx].all()


def test_short_tracking_gaps_stay_inside_one_flight():
    t, x, y, in_flight = path(noise=0)
    x, y = x.copy(), y.copy()
    gap = np.flatnonzero(in_flight)[8:11]  # three missing frames mid-flight
    x[gap] = y[gap] = np.nan
    idx = flight_indices(x, y, R)
    assert idx[0] == np.flatnonzero(in_flight)[0] and len(idx) >= in_flight.sum() - 5


def test_reflection_below_the_floor_is_not_flight():
    """A shiny floor: after landing, the tracker follows the ball's mirror image,
    which seems to keep falling through the floor along the same parabola."""
    t, x, y, in_flight = path(noise=0.0003, post=0.1)
    tau = t - 0.15
    after = tau > math.sqrt(2 * H / G)
    y = np.where(after, H + R - 0.5 * G * tau**2, y)  # continues below the floor
    f = fit(t, x, y)
    used_y = y[f.frames_used]
    assert used_y.min() > -R  # nothing more than a radius below the floor is fitted
    assert any("below the marked floor" in n for n in f.notes)
    assert abs(f.g.value - G) < 3 * f.g.sigma


def test_low_point_just_after_a_bounce_is_not_a_landing():
    """The flight starts just after a bounce, low and rising: that low point is
    the start of the flight, not where it lands."""
    t, x, y, in_flight = path(noise=0.0003, pre=0.0, post=0.0)
    tau = t - 0.0
    vy0 = 1.2  # leaves the floor upwards after a bounce
    y = R + 0.02 + vy0 * tau - 0.5 * G * tau**2
    keep = y > R
    x, y = np.where(keep, x, np.nan), np.where(keep, y, np.nan)
    f = fit(t, x, y)
    assert f.frames_used[0] == np.flatnonzero(keep & (x > 0))[0]


def test_camera_roll_from_the_direction_of_the_fall():
    from analysis import camera_roll, roll_is_real
    from calibration import rotate_points

    t, x, y, in_flight = path(noise=0)
    # World metres -> pixels (y down), then a camera rotated by 4 degrees.
    xp, yp = 500 + 400 * x, 500 - 400 * y
    xr, yr = rotate_points(xp, yp, math.radians(4), (480, 270))
    idx = np.flatnonzero(in_flight)
    angle, _ = camera_roll(t, xr, yr, idx)
    assert math.degrees(angle) == pytest.approx(-4, abs=1e-6)  # rotating by this undoes it
    assert roll_is_real(angle, 0.001)
    bx, by = rotate_points(xr, yr, angle, (480, 270))
    level, _ = camera_roll(t, bx, by, idx)
    assert abs(level) < 1e-6


def test_small_or_uncertain_roll_is_not_corrected():
    from analysis import roll_is_real

    assert not roll_is_real(math.radians(0.3), 0.0001)  # small enough to be drag
    assert not roll_is_real(math.radians(2), math.radians(1))  # not measured well enough
    assert not roll_is_real(math.radians(50), 0.0001)  # not a phone resting crooked


def test_high_frame_rate_noise_is_not_a_landing():
    """At 400 fps the ball moves little per frame, so tracking noise could look like it stopped falling."""
    t, x, y, in_flight = path(fps=400.0, noise=0.0008, seed=3)
    idx = flight_indices(x, y, R, t)
    flying = np.flatnonzero(in_flight)
    assert idx[0] <= flying[0] + 2
    assert idx[-1] >= flying[-1] - 8  # reaches the floor; not cut short mid-air
