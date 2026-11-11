"""Body-oriented simulation states and event records."""

from dataclasses import dataclass, field

import numpy as np

from mechanics.math.rotations import IDENTITY, Quat
from mechanics.math.vectors import Vec


@dataclass
class BodyState:
    position: Vec
    velocity: Vec
    acceleration: Vec
    orientation: Quat = field(default_factory=lambda: IDENTITY.copy())
    angular_velocity: Vec = field(default_factory=lambda: np.zeros(3))


@dataclass
class SimulationState:
    time: float
    bodies: dict[str, BodyState]
    energy: dict[str, float] = field(default_factory=dict)  # kinetic, potential, dissipated, ...
    regime: str = ""
    forces: dict[str, np.ndarray] = field(default_factory=dict)  # time-varying force vectors, by force id


@dataclass
class SimulationEvent:
    """A moment where something changes: a regime switch, an impact, the end of the motion.

    Position is continuous across an event; velocity may jump (impacts).
    v1 impacts are frictionless and normal-only: the impulse acts along the
    contact normal on the relative normal velocity, v_rel⁺ = −e·v_rel⁻.
    """

    id: str
    time: float
    type: str  # e.g. "stops", "starts_sliding", "starts_rolling", "reaches_end", "impact", "rope_slack"
    affected_bodies: list[str]
    pre_state: SimulationState
    post_state: SimulationState
    description: str
    from_regime: str = ""
    to_regime: str = ""
    contact_point: Vec | None = None
    contact_normal: Vec | None = None
    restitution: float | None = None
    impulse: Vec | None = None
