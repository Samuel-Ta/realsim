"""Vectors, quaternions and frames."""

import math

import numpy as np
import pytest

from mechanics.math import frames, rotations as rot
from mechanics.math.vectors import EX, EY, EZ, angle_between, component, from_horizontal, planar, unit, vec


def test_directions_from_the_horizontal():
    d = from_horizontal(30, towards="left")
    assert d == pytest.approx([-math.cos(math.radians(30)), 0.5, 0.0])
    assert from_horizontal(45, towards="right", up=False) == pytest.approx([math.sqrt(0.5), -math.sqrt(0.5), 0])
    assert planar(90) == pytest.approx(EY)
    with pytest.raises(ValueError):
        unit(vec())


def test_components_and_angles():
    assert component(vec(3, 4), EX) == pytest.approx(3)
    assert component(vec(3, 4), vec(0, 2)) == pytest.approx(4)  # the axis needn't be unit length
    assert angle_between(EX, EY) == pytest.approx(math.pi / 2)


def test_quaternions_rotate_round_trip_and_stay_normalised():
    q = rot.from_axis_angle(EZ, math.pi / 2)
    assert rot.rotate(q, EX) == pytest.approx(EY, abs=1e-12)
    rng = np.random.default_rng(1)
    for _ in range(50):
        q = rot.normalize(rng.normal(size=4))
        m = rot.to_matrix(q)
        assert m.T @ m == pytest.approx(np.eye(3), abs=1e-12)
        assert rot.from_matrix(m) == pytest.approx(q, abs=1e-12)
        v = rng.normal(size=3)
        assert rot.rotate(q, v) == pytest.approx(m @ v, abs=1e-12)


def test_slerp_ends_midpoint_and_short_arc():
    a = rot.IDENTITY
    b = rot.from_axis_angle(EZ, math.radians(90))
    assert rot.slerp(a, b, 0) == pytest.approx(a)
    assert rot.slerp(a, b, 1) == pytest.approx(b)
    mid = rot.slerp(a, b, 0.5)
    assert rot.rotate(mid, EX) == pytest.approx(unit(vec(1, 1)), abs=1e-12)
    assert np.linalg.norm(mid) == pytest.approx(1)
    # -b is the same rotation: slerp must still take the short way
    assert rot.slerp(a, -b, 0.5) == pytest.approx(mid, abs=1e-12)


def test_incline_frame_axes():
    f = frames.incline(30)
    assert f.x == pytest.approx([math.cos(math.radians(30)), -0.5, 0])  # down the slope
    assert f.y == pytest.approx([0.5, math.cos(math.radians(30)), 0])  # out of the surface
    assert f.z == pytest.approx(EZ)
    w = vec(0, -10)
    # gravity along the slope is g·sinθ, into the surface g·cosθ
    assert f.vector_to_local(w) == pytest.approx([5.0, -10 * math.cos(math.radians(30)), 0])
    left = frames.incline(30, descends="left")
    assert left.x[0] < 0 and left.y[1] > 0 and np.linalg.det(left.R) == pytest.approx(1)


def test_frames_transform_points_and_vectors_both_ways():
    f = frames.from_axes("f", vec(1, 2, 3), vec(0, 1, 0), vec(-1, 0, 0))
    p = vec(0.3, -0.7, 2.0)
    assert f.point_to_local(f.point_to_world(p)) == pytest.approx(p)
    assert f.vector_to_world(EX) == pytest.approx(EY)
    with pytest.raises(ValueError):
        frames.Frame("bad", vec(), np.diag([1.0, 1.0, -1.0]))  # left-handed
