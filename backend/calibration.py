"""Pixel -> metre conversion from a ruler of known length in the plane of motion.

The student marks the two ends of the ruler, the table edge (launch point) and
a point on the floor. The scale comes from the ruler; the origin is placed on
the floor directly below the table edge, matching physics.py.

Assumptions (also reported as experiment limitations): the camera looks
square-on at the plane of motion, the image rows are level, the ruler lies in
that plane, and lens distortion is negligible.
"""

import math
from dataclasses import dataclass

import numpy as np

Point = tuple[float, float]

SIZE_SYSTEMATIC = 0.04  # relative uncertainty of a ball's measured size in pixels...
SIZE_EDGE_PX = 0.7  # ...plus this many pixels of its diameter


@dataclass(frozen=True)
class Calibration:
    m_per_px: float
    m_per_px_sigma: float  # 1-sigma, from ruler length and click uncertainty
    origin_px: Point  # pixel position of world (0, 0)
    click_sigma_px: float  # 1-sigma uncertainty of one marked point, per axis

    @property
    def scale_rel_sigma(self) -> float:
        return self.m_per_px_sigma / self.m_per_px

    @classmethod
    def from_ruler(
        cls,
        end_a: Point,
        end_b: Point,
        length_m: float,
        origin_px: Point,
        length_sigma_m: float = 0.0005,
        click_sigma_px: float = 1.0,
    ) -> "Calibration":
        """Scale from the ruler's two marked ends.

        Uncertainty: each marked end is off by click_sigma_px along the ruler,
        so the pixel length has sigma sqrt(2)*click_sigma_px; combined in
        quadrature with the ruler's own length uncertainty:
            (s_scale/scale)^2 = (s_L/L)^2 + (s_d/d)^2
        """
        if length_m <= 0:
            raise ValueError("ruler length must be > 0")
        d_px = math.dist(end_a, end_b)
        if d_px < 10:
            raise ValueError("ruler ends are too close together; mark the two ends of the ruler")
        scale = length_m / d_px
        rel = math.hypot(length_sigma_m / length_m, math.sqrt(2) * click_sigma_px / d_px)
        return cls(m_per_px=scale, m_per_px_sigma=scale * rel, origin_px=origin_px, click_sigma_px=click_sigma_px)

    @classmethod
    def from_ball(
        cls,
        diameter_px: float,
        diameter_px_sigma: float,
        diameter_m: float,
        origin_px: Point,
        diameter_sigma_m: float = 0.001,
        click_sigma_px: float = 1.0,
    ) -> "Calibration":
        """Scale from a ball of known size: no ruler needed, at the cost of precision.

        Uncertainty, in quadrature: the ball's real size, the scatter of its
        measured size, and a systematic for how well any method finds a soft
        edge: SIZE_SYSTEMATIC plus SIZE_EDGE_PX of the diameter. Those two come
        from tests on synthetic and real video (errors from -6% to +6%).
        """
        if diameter_m <= 0:
            raise ValueError("the ball's diameter must be > 0")
        if diameter_px < 4:
            raise ValueError("the ball looks too small in the video to measure its size; film closer or use a ruler")
        scale = diameter_m / diameter_px
        rel = math.hypot(
            diameter_sigma_m / diameter_m,
            diameter_px_sigma / diameter_px,
            SIZE_SYSTEMATIC,
            SIZE_EDGE_PX / diameter_px,
        )
        return cls(m_per_px=scale, m_per_px_sigma=scale * rel, origin_px=origin_px, click_sigma_px=click_sigma_px)

    def to_world(self, x_px, y_px) -> tuple[np.ndarray, np.ndarray]:
        """Pixel coordinates (y down) -> metres (y up) relative to the origin."""
        ox, oy = self.origin_px
        x = (np.asarray(x_px, float) - ox) * self.m_per_px
        y = (oy - np.asarray(y_px, float)) * self.m_per_px
        return x, y

    def length_m(self, a: Point, b: Point) -> tuple[float, float]:
        """Distance between two marked points, with its 1-sigma uncertainty."""
        d_px = math.dist(a, b)
        value = d_px * self.m_per_px
        sigma = math.hypot(d_px * self.m_per_px_sigma, math.sqrt(2) * self.click_sigma_px * self.m_per_px)
        return value, sigma


def rotate_points(x_px, y_px, angle_rad: float, centre: Point) -> tuple[np.ndarray, np.ndarray]:
    """Rotate pixel coordinates about a centre, to undo a rotated camera."""
    c, s = math.cos(angle_rad), math.sin(angle_rad)
    dx, dy = np.asarray(x_px, float) - centre[0], np.asarray(y_px, float) - centre[1]
    return centre[0] + c * dx - s * dy, centre[1] + s * dx + c * dy


def origin_below_edge(table_edge_px: Point, floor_px: Point) -> Point:
    """World origin: the floor point directly below the table edge.

    Uses the edge's column and the floor's row, assuming level image rows.
    """
    return table_edge_px[0], floor_px[1]
