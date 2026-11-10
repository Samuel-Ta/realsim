"""Moments of forces, and resultants of force systems."""

from collections.abc import Iterable

import numpy as np

from ..math.vectors import Vec
from .force import Couple, Force


def moment(r: Vec, f: Vec) -> Vec:
    """M = r × F."""
    return np.cross(np.asarray(r, float), np.asarray(f, float))


def moment_about(force: Force, about: Vec) -> Vec:
    return moment(force.point - np.asarray(about, float), force.vector)


def resultant(forces: Iterable[Force]) -> Vec:
    total = np.zeros(3)
    for f in forces:
        total = total + f.vector
    return total


def resultant_moment(forces: Iterable[Force], about: Vec, couples: Iterable[Couple] = ()) -> Vec:
    total = np.zeros(3)
    for f in forces:
        total = total + moment_about(f, about)
    for c in couples:
        total = total + c.moment
    return total
