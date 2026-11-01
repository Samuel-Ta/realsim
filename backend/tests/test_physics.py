"""Physics functions checked against hand-calculated values (g = 9.81 m/s^2)."""

import math

import numpy as np
import pytest

from physics import (
    G,
    horizontal_launch_trajectory,
    horizontal_range,
    impact_velocity,
    ramp_launch_speed,
    time_of_flight,
)

REL = 1e-4


# h = 1.0 m: t = sqrt(2/9.81) = 0.451524 s; v0 = 2.0 m/s -> R = 0.903047 m
def test_time_of_flight_one_metre():
    assert time_of_flight(1.0) == pytest.approx(0.451524, rel=REL)


def test_range_one_metre():
    assert horizontal_range(1.0, 2.0) == pytest.approx(0.903047, rel=REL)


# h = 0.80 m, v0 = 1.5 m/s:
#   t = sqrt(1.6/9.81) = 0.403855 s, R = 0.605783 m
#   vy = 9.81 * t = 3.961818 m/s, speed = sqrt(1.5^2 + vy^2) = 4.236272 m/s
#   angle = atan(vy / 1.5) = 69.2626 deg below horizontal
def test_table_example_flight_and_range():
    assert time_of_flight(0.80) == pytest.approx(0.403855, rel=REL)
    assert horizontal_range(0.80, 1.5) == pytest.approx(0.605783, rel=REL)


def test_table_example_impact_velocity():
    v = impact_velocity(0.80, 1.5)
    assert v.vx == pytest.approx(1.5)
    assert v.vy == pytest.approx(3.961818, rel=REL)
    assert v.speed == pytest.approx(4.236272, rel=REL)
    assert v.angle_deg == pytest.approx(69.2626, rel=REL)


def test_custom_g_is_used():
    # Moon, g = 1.62: t = sqrt(2*1/1.62) = 1.111111 s
    assert time_of_flight(1.0, g=1.62) == pytest.approx(1.111111, rel=REL)


def test_vertical_drop_when_v0_is_zero():
    assert horizontal_range(0.80, 0.0) == 0.0
    v = impact_velocity(0.80, 0.0)
    assert v.angle_deg == pytest.approx(90.0)


class TestTrajectory:
    h, v0 = 0.80, 1.5

    def test_endpoints(self):
        t, x, y = horizontal_launch_trajectory(self.h, self.v0)
        assert (t[0], x[0], y[0]) == (0.0, 0.0, self.h)
        assert t[-1] == pytest.approx(time_of_flight(self.h), rel=1e-12)
        assert x[-1] == pytest.approx(horizontal_range(self.h, self.v0), rel=1e-12)
        assert y[-1] == 0.0

    def test_matches_equations_of_motion(self):
        t, x, y = horizontal_launch_trajectory(self.h, self.v0)
        np.testing.assert_allclose(x, self.v0 * t)
        np.testing.assert_allclose(y, self.h - 0.5 * G * t**2, atol=1e-12)

    def test_y_never_below_floor_and_monotonic(self):
        _, x, y = horizontal_launch_trajectory(self.h, self.v0)
        assert np.all(y >= 0)
        assert np.all(np.diff(y) < 0)
        assert np.all(np.diff(x) > 0)

    def test_n_points(self):
        t, x, y = horizontal_launch_trajectory(self.h, self.v0, n_points=17)
        assert len(t) == len(x) == len(y) == 17

    def test_rejects_too_few_points(self):
        with pytest.raises(ValueError):
            horizontal_launch_trajectory(self.h, self.v0, n_points=1)


# h_ramp = 0.10 m: rolling sphere sqrt(10/7 * 9.81 * 0.1) = 1.183819 m/s,
# sliding sqrt(2 * 9.81 * 0.1) = 1.400714 m/s, ratio sqrt(5/7) = 0.845154
def test_ramp_rolling_sphere():
    assert ramp_launch_speed(0.10, model="rolling_sphere") == pytest.approx(1.183819, rel=REL)


def test_ramp_sliding():
    assert ramp_launch_speed(0.10, model="sliding") == pytest.approx(1.400714, rel=REL)


def test_ramp_rolling_is_about_15_percent_slower():
    ratio = ramp_launch_speed(0.10) / ramp_launch_speed(0.10, model="sliding")
    assert ratio == pytest.approx(math.sqrt(5 / 7), rel=1e-12)
    assert 1 - ratio == pytest.approx(0.1548, abs=1e-3)


def test_ramp_unknown_model():
    with pytest.raises(ValueError):
        ramp_launch_speed(0.10, model="cube")  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "call",
    [
        lambda: time_of_flight(0.0),
        lambda: time_of_flight(-1.0),
        lambda: time_of_flight(1.0, g=0.0),
        lambda: time_of_flight(1.0, g=-9.81),
        lambda: horizontal_range(1.0, -0.1),
        lambda: impact_velocity(1.0, -0.1),
        lambda: horizontal_launch_trajectory(0.0, 1.0),
        lambda: ramp_launch_speed(0.0),
        lambda: ramp_launch_speed(0.1, g=0.0),
        lambda: time_of_flight(float("nan")),
    ],
)
def test_invalid_inputs_raise(call):
    with pytest.raises(ValueError):
        call()


def test_range_scales_linearly_with_v0_and_with_sqrt_h():
    base = horizontal_range(0.5, 1.0)
    assert horizontal_range(0.5, 3.0) == pytest.approx(3 * base)
    assert horizontal_range(2.0, 1.0) == pytest.approx(2 * base)  # 4x height -> 2x range
