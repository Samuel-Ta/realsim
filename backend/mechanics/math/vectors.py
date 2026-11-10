"""3D vectors as numpy arrays of shape (3,)."""

import math

import numpy as np

Vec = np.ndarray

EX = np.array([1.0, 0.0, 0.0])
EY = np.array([0.0, 1.0, 0.0])
EZ = np.array([0.0, 0.0, 1.0])
ZERO = np.zeros(3)


def vec(x: float = 0.0, y: float = 0.0, z: float = 0.0) -> Vec:
    return np.array([float(x), float(y), float(z)])


def norm(v: Vec) -> float:
    return float(np.linalg.norm(v))


def unit(v: Vec) -> Vec:
    n = norm(v)
    if n == 0.0 or not math.isfinite(n):
        raise ValueError("a direction needs a non-zero, finite vector")
    return np.asarray(v, dtype=float) / n


def planar(angle_deg: float, magnitude: float = 1.0) -> Vec:
    """A vector in the xy plane, at an angle measured anticlockwise from +x."""
    a = math.radians(angle_deg)
    return vec(magnitude * math.cos(a), magnitude * math.sin(a))


def from_horizontal(angle_deg: float, *, towards: str = "right", up: bool = True) -> Vec:
    """A unit direction at an angle from the horizontal, pointing right or left, and up or down.

    The convention textbooks use for cables: "cable 1 makes 30° with the horizontal, up to the left".
    """
    if towards not in ("right", "left"):
        raise ValueError("towards must be 'right' or 'left'")
    a = math.radians(angle_deg)
    x = math.cos(a) * (1.0 if towards == "right" else -1.0)
    y = math.sin(a) * (1.0 if up else -1.0)
    return vec(x, y)


def component(v: Vec, axis: Vec) -> float:
    """The signed component of v along an axis (the axis need not be unit length)."""
    return float(np.dot(v, unit(axis)))


def angle_between(a: Vec, b: Vec) -> float:
    """The angle between two vectors, in radians."""
    c = float(np.dot(unit(a), unit(b)))
    return math.acos(max(-1.0, min(1.0, c)))
