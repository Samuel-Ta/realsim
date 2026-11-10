"""Explicit coordinate frames. Every vector and point says which frame it is in by going through one."""

import math
from dataclasses import dataclass

import numpy as np

from .rotations import Quat, from_matrix, to_matrix
from .vectors import Vec, unit, vec


@dataclass(frozen=True)
class Frame:
    """A frame: an origin and three axes, all in world coordinates.

    R's columns are the frame's x, y and z axes in the world, so
    world = origin + R @ local.
    """

    name: str
    origin: Vec
    R: np.ndarray

    def __post_init__(self) -> None:
        R = np.asarray(self.R, dtype=float)
        if R.shape != (3, 3) or not np.allclose(R.T @ R, np.eye(3), atol=1e-9) or np.linalg.det(R) < 0:
            raise ValueError(f"frame {self.name!r}: axes must be orthonormal and right-handed")

    @property
    def x(self) -> Vec:
        return self.R[:, 0]

    @property
    def y(self) -> Vec:
        return self.R[:, 1]

    @property
    def z(self) -> Vec:
        return self.R[:, 2]

    @property
    def quaternion(self) -> Quat:
        return from_matrix(self.R)

    def vector_to_world(self, v: Vec) -> Vec:
        return self.R @ np.asarray(v, dtype=float)

    def vector_to_local(self, v: Vec) -> Vec:
        return self.R.T @ np.asarray(v, dtype=float)

    def point_to_world(self, p: Vec) -> Vec:
        return self.origin + self.R @ np.asarray(p, dtype=float)

    def point_to_local(self, p: Vec) -> Vec:
        return self.R.T @ (np.asarray(p, dtype=float) - self.origin)

    def rotated(self, q: Quat, name: str | None = None) -> "Frame":
        """The same origin, axes turned by a rotation given in world coordinates."""
        return Frame(name or self.name, self.origin, to_matrix(q) @ self.R)


WORLD = Frame("world", vec(), np.eye(3))


def from_axes(name: str, origin: Vec, x_axis: Vec, y_axis: Vec) -> Frame:
    """A frame from its x axis and (approximately) its y axis; y is made exactly perpendicular."""
    x = unit(x_axis)
    y = unit(np.asarray(y_axis, dtype=float) - np.dot(y_axis, x) * x)
    return Frame(name, np.asarray(origin, dtype=float), np.column_stack([x, y, np.cross(x, y)]))


def incline(theta_deg: float, origin: Vec | None = None, *, descends: str = "right") -> Frame:
    """Axes along a slope: x down the slope, y out of the surface (the outward normal), z = x × y.

    The slope makes theta with the horizontal and goes down towards +x ("right") or -x ("left").
    For a slope going down to the right, z points towards the viewer; to the left, away from them.
    """
    if descends not in ("right", "left"):
        raise ValueError("descends must be 'right' or 'left'")
    t = math.radians(theta_deg)
    s = 1.0 if descends == "right" else -1.0
    down = vec(s * math.cos(t), -math.sin(t))
    normal = vec(s * math.sin(t), math.cos(t))
    return from_axes("incline", origin if origin is not None else vec(), down, normal)
