"""A force acts on a body at a point, both in world coordinates."""

from dataclasses import dataclass

import numpy as np

from ..math.vectors import Vec, norm

FORCE_KINDS = ("gravity", "normal", "friction", "tension", "applied", "reaction", "spring")


@dataclass(frozen=True)
class Force:
    id: str
    kind: str
    body: str
    point: Vec  # application point, world, m
    vector: Vec  # world, N
    label: str = ""

    def __post_init__(self) -> None:
        if self.kind not in FORCE_KINDS:
            raise ValueError(f"unknown force kind {self.kind!r}")
        if not np.all(np.isfinite(self.vector)) or not np.all(np.isfinite(self.point)):
            raise ValueError(f"force {self.id!r} must be finite")

    @property
    def magnitude(self) -> float:
        return norm(self.vector)


@dataclass(frozen=True)
class Couple:
    """A pure moment (N·m, world) acting on a body."""

    id: str
    body: str
    moment: Vec
    label: str = ""


def weight(body: str, mass_kg: float, centre: Vec, g: float, id: str | None = None) -> Force:
    if mass_kg <= 0 or g <= 0:
        raise ValueError("mass and g must be positive")
    return Force(id or f"W_{body}", "gravity", body, np.asarray(centre, float), np.array([0.0, -mass_kg * g, 0.0]), "W")
