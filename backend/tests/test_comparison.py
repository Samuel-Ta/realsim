"""Prediction vs measurement: rows, verdicts and deterministic checks."""

import math
import re
from dataclasses import asdict

import numpy as np
import pytest
from fastapi.testclient import TestClient

import api
import physics
from analysis import fit_flight
from comparison import compare, verdict
from schemas import FlightFit, Prediction, ValueWithSigma

R_BALL = 0.02


def measured_trial(v0=1.5, h=0.8, g=9.81, vy0=0.0, tilt_deg=0.0, noise=0.0007, seed=0, fps=60) -> FlightFit:
    """A measured trial as the API would produce it, from simulated tracked points."""
    rng = np.random.default_rng(seed)
    t_f = (vy0 + math.sqrt(vy0**2 + 2 * g * h)) / g
    t = (np.arange(int((0.15 + t_f + 0.15) * fps)) + 0.3) / fps
    tau = t - 0.15
    x = v0 * tau
    y = np.where(tau < 0, h + R_BALL, h + R_BALL + vy0 * tau - 0.5 * g * tau**2)
    y = np.where(tau > t_f, R_BALL, y)
    a = math.radians(tilt_deg)
    x, y = x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)
    x = x + rng.normal(0, noise, len(t))
    y = y + rng.normal(0, noise, len(t))
    f = fit_flight(t, x, y, m_per_px=0.002, scale_rel_sigma=0.004, origin_sigma_m=0.002, ball_radius_m=R_BALL)
    return FlightFit(
        **asdict(f), table_height_m=ValueWithSigma(value=h + rng.normal(0, 0.003), sigma=0.004), scale_rel_sigma=0.004, fps=fps
    )


def rows_by_id(res):
    return {r.id: r for r in res.rows}


def checks_by_id(res):
    return {c.id: c for c in res.checks}


@pytest.mark.parametrize("z, expected", [(0.5, "agrees"), (-1.99, "agrees"), (2.5, "marginal"), (-3.5, "differs")])
def test_verdict_thresholds(z, expected):
    assert verdict(z) == expected


def test_matching_prediction_agrees_everywhere():
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), [measured_trial()])
    rows = rows_by_id(res)
    assert set(rows) == {"g", "v0", "table_height", "landing_x", "landing_x_measured_inputs"}
    for r in res.rows:
        assert r.verdict == "agrees", (r.id, r.z)
    assert rows["g"].predicted_basis == "assumed standard value"
    assert rows["landing_x"].predicted == pytest.approx(physics.horizontal_range(0.8, 1.5))
    assert rows["landing_x_measured_inputs"].uses_measured_inputs
    assert not rows["landing_x"].uses_measured_inputs
    checks = checks_by_id(res)
    assert checks["trials"].status == "flag"  # one trial: spread unknown
    assert checks["launch_angle"].status == "ok"
    assert checks["horizontal_accel"].status == "ok"
    assert checks["fit_quality"].status == "ok"
    assert {lim.id for lim in res.limitations} >= {"camera_square", "ruler_in_plane", "no_air_resistance", "point_particle"}


def test_wrong_stated_speed_is_caught_but_model_with_measured_inputs_agrees():
    """The student states 2.0 m/s but the ball really leaves at 1.5 m/s."""
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=2.0, g_m_s2=9.81), [measured_trial()])
    rows = rows_by_id(res)
    assert rows["v0"].verdict == "differs" and rows["v0"].difference < 0
    assert rows["landing_x"].verdict == "differs"
    assert rows["landing_x_measured_inputs"].verdict == "agrees"
    assert rows["g"].verdict == "agrees"


def test_ramp_rolling_vs_sliding():
    """A ball that really rolls: its launch speed matches the rolling-sphere model, not the sliding one."""
    g = 9.81
    h_ramp = 0.12
    v_roll = physics.ramp_launch_speed(h_ramp, g, model="rolling_sphere")
    pred = Prediction(
        table_height_m=0.8, launch_speed_m_s=v_roll, g_m_s2=g, launch_speed_source="ramp_rolling_sphere", ramp_height_m=h_ramp
    )
    res = compare(pred, [measured_trial(v0=v_roll)])
    rows = rows_by_id(res)
    assert "v0" not in rows
    assert rows["v0_rolling_sphere"].verdict == "agrees"
    assert "used for the plotted prediction" in rows["v0_rolling_sphere"].predicted_basis
    assert rows["v0_sliding"].verdict == "differs"
    assert rows["v0_sliding"].relative == pytest.approx(math.sqrt(5 / 7) - 1, abs=0.02)  # ~15% slower
    assert "rolling sphere" in checks_by_id(res)["ramp_model"].detail


def test_launch_angle_flagged():
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), [measured_trial(vy0=-0.3)])
    c = checks_by_id(res)["launch_angle"]
    assert c.status == "flag"
    assert "-11" in c.detail  # atan(-0.3 / 1.5) = -11.3 degrees


def test_camera_tilt_flagged():
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), [measured_trial(tilt_deg=4)])
    c = checks_by_id(res)["horizontal_accel"]
    assert c.status == "flag"
    angle = float(re.search(r"rotated by about ([+-][\d.]+)", c.detail).group(1))
    assert angle == pytest.approx(4, abs=0.6)


def test_few_flight_frames_flagged():
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), [measured_trial(fps=20)])
    c = checks_by_id(res)["frames"]
    assert c.status == "flag" and "60 fps" in c.detail


def test_low_frame_rate_with_enough_points_is_only_advice():
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), [measured_trial(fps=30)])
    c = checks_by_id(res)["frames"]
    assert c.status == "ok" and "60 fps" in c.detail


def test_several_trials_combine():
    trials = [measured_trial(seed=s) for s in range(4)]
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), trials)
    g = rows_by_id(res)["g"].measured
    assert g.n == 4 and g.spread is not None
    assert g.sigma < trials[0].g.sigma
    assert res.n_trials == 4
    assert checks_by_id(res)["trials"].status == "ok"


def test_ball_radius_offset_reported():
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), [measured_trial()])
    c = checks_by_id(res)["ball_radius_offset"]
    assert c.status == "info" and "2.0 cm" in c.detail


def test_uncertainty_source_named():
    res = compare(Prediction(table_height_m=0.8, launch_speed_m_s=1.5, g_m_s2=9.81), [measured_trial()])
    assert "dominated by" in checks_by_id(res)["uncertainty_source"].detail


def test_compare_endpoint():
    client = TestClient(api.app)
    trial = measured_trial().model_dump()
    body = {"prediction": {"table_height_m": 0.8, "launch_speed_m_s": 1.5, "g_m_s2": 9.81}, "trials": [trial]}
    r = client.post("/api/compare", json=body)
    assert r.status_code == 200, r.text
    assert {row["id"] for row in r.json()["rows"]} >= {"g", "v0", "landing_x"}
    assert client.post("/api/compare", json={**body, "trials": []}).status_code == 422
