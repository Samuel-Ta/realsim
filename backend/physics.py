"""Theoretical model for a ball leaving a table horizontally.

Pure functions, SI units. Coordinates: origin on the floor directly below the
table edge, x along the launch direction, y up (positive). Nothing in this
module ever sees measured data.
"""

from dataclasses import dataclass
from typing import Literal

import numpy as np

G = 9.81  # m/s^2, standard value used when a problem does not give one

RampModel = Literal["rolling_sphere", "sliding"]


@dataclass(frozen=True)
class ImpactVelocity:
    vx: float  # m/s, horizontal component
    vy: float  # m/s, downward component (positive number)
    speed: float  # m/s
    angle_deg: float  # degrees below the horizontal


def _check_height(h: float, name: str = "h") -> None:
    if not h > 0:
        raise ValueError(f"{name} must be > 0, got {h}")


def _check_g(g: float) -> None:
    if not g > 0:
        raise ValueError(f"g must be > 0, got {g}")


def _check_speed(v0: float) -> None:
    if not v0 >= 0:
        raise ValueError(f"v0 must be >= 0, got {v0}")


def time_of_flight(h: float, g: float = G) -> float:
    """Time to fall height h from rest vertically: t = sqrt(2h/g)."""
    _check_height(h)
    _check_g(g)
    return float(np.sqrt(2.0 * h / g))


def horizontal_range(h: float, v0: float, g: float = G) -> float:
    """Horizontal distance from the table edge to the landing point: R = v0 * sqrt(2h/g)."""
    _check_speed(v0)
    return v0 * time_of_flight(h, g)


def impact_velocity(h: float, v0: float, g: float = G) -> ImpactVelocity:
    """Velocity at the moment the ball reaches the floor."""
    _check_speed(v0)
    t = time_of_flight(h, g)
    vy = g * t
    return ImpactVelocity(
        vx=v0,
        vy=vy,
        speed=float(np.hypot(v0, vy)),
        angle_deg=float(np.degrees(np.arctan2(vy, v0))),
    )


def horizontal_launch_trajectory(
    h: float, v0: float, g: float = G, n_points: int = 200
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Sample x(t) = v0*t, y(t) = h - g*t^2/2 from launch to landing.

    Returns (t, x, y) arrays of length n_points.
    """
    _check_speed(v0)
    if n_points < 2:
        raise ValueError(f"n_points must be >= 2, got {n_points}")
    t_flight = time_of_flight(h, g)
    t = np.linspace(0.0, t_flight, n_points)
    x = v0 * t
    y = h - 0.5 * g * t**2
    y[-1] = 0.0  # remove round-off so the path ends exactly on the floor
    return t, x, y


def ramp_launch_speed(h_ramp: float, g: float = G, model: RampModel = "rolling_sphere") -> float:
    """Speed at the bottom of a ramp of vertical drop h_ramp, starting from rest.

    sliding:        all potential energy becomes translation, v = sqrt(2 g h)
    rolling_sphere: a solid sphere rolling without slipping keeps 2/7 of its
                    kinetic energy in rotation, v = sqrt((10/7) g h)
    """
    _check_height(h_ramp, "h_ramp")
    _check_g(g)
    if model == "sliding":
        return float(np.sqrt(2.0 * g * h_ramp))
    if model == "rolling_sphere":
        return float(np.sqrt(10.0 / 7.0 * g * h_ramp))
    raise ValueError(f"unknown ramp model {model!r}")
