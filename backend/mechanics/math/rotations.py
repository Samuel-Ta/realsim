"""Rotations as unit quaternions [w, x, y, z], so orientation works in 3D, not just one angle."""

import math

import numpy as np

from .vectors import Vec, unit

Quat = np.ndarray

IDENTITY = np.array([1.0, 0.0, 0.0, 0.0])


def normalize(q: Quat) -> Quat:
    n = float(np.linalg.norm(q))
    if n == 0.0:
        raise ValueError("a zero quaternion is not a rotation")
    q = np.asarray(q, dtype=float) / n
    return q if q[0] >= 0 else -q  # one sign for each rotation, so comparisons are simple


def from_axis_angle(axis: Vec, angle_rad: float) -> Quat:
    a = unit(axis)
    s = math.sin(angle_rad / 2.0)
    return np.array([math.cos(angle_rad / 2.0), a[0] * s, a[1] * s, a[2] * s])


def multiply(p: Quat, q: Quat) -> Quat:
    """p then q applied as p * q: rotating by q first, then by p."""
    w1, x1, y1, z1 = p
    w2, x2, y2, z2 = q
    return np.array(
        [
            w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2,
            w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
            w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
            w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
        ]
    )


def conjugate(q: Quat) -> Quat:
    return np.array([q[0], -q[1], -q[2], -q[3]])


def rotate(q: Quat, v: Vec) -> Vec:
    p = np.array([0.0, *v])
    return multiply(multiply(q, p), conjugate(q))[1:]


def to_matrix(q: Quat) -> np.ndarray:
    w, x, y, z = normalize(q)
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
            [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
            [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
        ]
    )


def from_matrix(m: np.ndarray) -> Quat:
    """Shepperd's method: stable for every rotation matrix."""
    t = float(np.trace(m))
    if t > 0:
        s = math.sqrt(t + 1.0) * 2
        q = [0.25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s]
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        q = [(m[2, 1] - m[1, 2]) / s, 0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s]
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        q = [(m[0, 2] - m[2, 0]) / s, (m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s]
    else:
        s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
        q = [(m[1, 0] - m[0, 1]) / s, (m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s]
    return normalize(np.array(q))


def slerp(q0: Quat, q1: Quat, u: float) -> Quat:
    """Spherical interpolation, along the shorter arc."""
    q0, q1 = normalize(q0), np.asarray(q1, dtype=float) / np.linalg.norm(q1)
    d = float(np.dot(q0, q1))
    if d < 0:
        q1, d = -q1, -d
    if d > 0.9995:  # nearly the same: linear is accurate and avoids dividing by ~0
        return normalize(q0 + u * (q1 - q0))
    th = math.acos(d)
    return normalize((math.sin((1 - u) * th) * q0 + math.sin(u * th) * q1) / math.sin(th))
