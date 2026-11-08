"""Undo a badly placed phone: build a virtual side-on view of the plane of motion.

A flat plane seen at an angle is a perspective view of it. Two things in the
video reveal that view, and both depend on the same two numbers (p, q), which
give the plane's orientation:

  - depth: for points on a plane, 1/depth is linear in image position, so the
    ball's apparent size is d = d0 * w, with w = 1 + p*u + q*v (u, v centred
    and divided by the image width);
  - timing: seen side-on, both image coordinates of a ball in flight are
    quadratic in time. Under perspective they become quadratic / w.

Fitting both at once gives (p, q) and their uncertainty. The camera is then
turned, in software, to look straight at the plane. That needs the focal length,
which a video file doesn't reliably state, so a phone's typical value is
assumed; the results barely depend on it (tested with 0.72 and 0.9 x width).

One throw only pins the angle down to several degrees, so the view is changed
only when a tilt is clearly detected, and the angle's uncertainty is then
carried into the results.
"""

import math
from dataclasses import dataclass

import numpy as np
from scipy.optimize import least_squares

FOCAL_FACTOR = 0.8  # focal length / image width, typical of a phone's main camera
TILT_DETECTED_SIGMA = 2.5  # how clearly a tilt must show before the view is changed
MAX_PQ = 0.9  # the fit stays within this: about 36 degrees off side-on, far enough for a propped-up phone
SIZE_OUTLIER = 0.3  # a size this far from the typical one isn't the ball alone (it has merged with something)
TRACK_SIGMA_PX = 0.5  # starting weights; the covariance is rescaled by the real scatter
SIZE_SIGMA_REL = 0.05
MIN_POINTS = 8


@dataclass(frozen=True)
class PlaneTilt:
    p: float
    q: float
    p_sigma: float
    q_sigma: float

    @property
    def detected(self) -> bool:
        return abs(self.p) > TILT_DETECTED_SIGMA * self.p_sigma or abs(self.q) > TILT_DETECTED_SIGMA * self.q_sigma

    @property
    def degrees(self) -> float:
        """Angle between the camera's axis and the plane's normal."""
        return math.degrees(math.atan(FOCAL_FACTOR * math.hypot(self.p, self.q)))

    def precision_degrees(self) -> float:
        """Roughly how well one throw pins the angle down (1 sigma, the worse direction)."""
        return max(1.0, math.degrees(math.atan(FOCAL_FACTOR * max(self.p_sigma, self.q_sigma))))


LEVEL = PlaneTilt(0.0, 0.0, 0.0, 0.0)


def estimate_tilt(
    t: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    width: int,
    height: int,
    size_u: np.ndarray,
    size_v: np.ndarray,
    diameters: np.ndarray,
) -> PlaneTilt | None:
    """Fit (p, q). None if too few frames.

    t, u, v: pixel positions in flight, for the timing. size_u, size_v, diameters:
    the ball's size wherever it was tracked: the size rule holds anywhere in the
    plane, and rolling on the table and floor adds a lot of reach.
    """
    if len(t) < MIN_POINTS:
        return None
    un, vn = (u - width / 2) / width, (v - height / 2) / width
    tau = t - t.mean()
    design = np.vstack([np.ones_like(tau), tau, tau**2]).T
    sized = ~np.isnan(diameters) & ~np.isnan(size_u) & ~np.isnan(size_v)
    if sized.any():
        sized &= np.abs(np.nan_to_num(diameters, nan=0.0) / np.median(diameters[sized]) - 1) < SIZE_OUTLIER
    su, sv, sd = (size_u[sized] - width / 2) / width, (size_v[sized] - height / 2) / width, diameters[sized]

    def residuals(pq: np.ndarray) -> np.ndarray:
        w = 1 + pq[0] * un + pq[1] * vn
        out = []
        for c in (un / w, vn / w):
            coef, *_ = np.linalg.lstsq(design, c, rcond=None)
            out.append((c - design @ coef) * w * width / TRACK_SIGMA_PX)
        if len(sd) >= MIN_POINTS:
            ws = 1 + pq[0] * su + pq[1] * sv
            out.append((sd / (np.median(sd / ws) * ws) - 1) / SIZE_SIGMA_REL)
        return np.concatenate(out)

    sol = least_squares(residuals, [0.0, 0.0], loss="soft_l1", bounds=([-MAX_PQ, -MAX_PQ], [MAX_PQ, MAX_PQ]))
    dof = max(1, len(sol.fun) - 2)
    cov = np.linalg.pinv(sol.jac.T @ sol.jac) * max(1.0, float(np.sum(sol.fun**2)) / dof)
    return PlaneTilt(float(sol.x[0]), float(sol.x[1]), float(math.sqrt(cov[0, 0])), float(math.sqrt(cov[1, 1])))


@dataclass(frozen=True)
class SideOnView:
    """A software camera looking straight at the plane of motion."""

    rotation: np.ndarray
    normal: np.ndarray  # the plane's normal, in the real camera's axes
    focal_px: float
    centre: tuple[float, float]

    @classmethod
    def from_pq(cls, p: float, q: float, width: int, height: int) -> "SideOnView":
        f = FOCAL_FACTOR * width
        n = np.array([p * FOCAL_FACTOR, q * FOCAL_FACTOR, 1.0])
        n /= np.linalg.norm(n)
        z = np.array([0.0, 0.0, 1.0])
        axis = np.cross(n, z)
        s = float(np.linalg.norm(axis))
        if s < 1e-9:
            rotation = np.eye(3)
        else:
            a = axis / s
            cross = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
            rotation = np.eye(3) + s * cross + (1 - float(n @ z)) * cross @ cross  # Rodrigues: n -> z
        return cls(rotation, n, f, (width / 2, height / 2))

    def matrix(self) -> np.ndarray:
        """The same mapping as apply, as a 3x3 homography on pixels."""
        f, (cx, cy) = self.focal_px, self.centre
        K = np.array([[f, 0.0, cx], [0.0, f, cy], [0.0, 0.0, 1.0]])
        return K @ self.rotation @ np.linalg.inv(K)

    def _rays(self, u, v) -> np.ndarray:
        x = (np.asarray(u, float) - self.centre[0]) / self.focal_px
        y = (np.asarray(v, float) - self.centre[1]) / self.focal_px
        return np.vstack([np.atleast_1d(x), np.atleast_1d(y), np.ones_like(np.atleast_1d(x))])

    def apply(self, u, v) -> tuple[np.ndarray, np.ndarray]:
        """Where pixels land in the side-on view. NaNs stay NaN."""
        X = self.rotation @ self._rays(u, v)
        return self.focal_px * X[0] / X[2] + self.centre[0], self.focal_px * X[1] / X[2] + self.centre[1]

    def size_in_view(self, diameters, u, v) -> np.ndarray:
        """The ball's size as this view would see it, from its size in the real image.

        The real size gives the ball's depth along the camera's axis; the view
        sees it at its distance along the plane's normal.
        """
        return np.asarray(diameters, float) / (self.normal @ self._rays(u, v))
