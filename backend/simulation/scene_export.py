"""Turning engine objects into the scene graph: frames, timelines, force display sizes."""

import numpy as np

from mechanics.math.frames import Frame

from .scene import BodySample, CheckModel, EventModel, ForceDisplay, ForceRecord, FrameModel, Sample, SegmentModel, TimelineModel
from .state import SimulationState
from .timeline import Timeline
from .validation import Check


def v3(v) -> tuple[float, float, float]:
    a = np.asarray(v, dtype=float)
    return (float(a[0]), float(a[1]), float(a[2]))


def frame_model(f: Frame, label: str = "") -> FrameModel:
    return FrameModel(id=f.name, origin=v3(f.origin), axes=(v3(f.x), v3(f.y), v3(f.z)), label=label)


def sample(s: SimulationState) -> Sample:
    return Sample(
        t=float(s.time),
        bodies={
            k: BodySample(p=v3(b.position), v=v3(b.velocity), a=v3(b.acceleration), q=tuple(float(x) for x in b.orientation), w=v3(b.angular_velocity))
            for k, b in s.bodies.items()
        },
        energy={k: float(v) for k, v in s.energy.items()},
        forces={k: v3(v) for k, v in s.forces.items()},
    )


def timeline_model(tl: Timeline) -> TimelineModel:
    return TimelineModel(
        segments=[SegmentModel(regime=s.regime, t0=s.t0, t1=s.t1, samples=[sample(x) for x in s.states]) for s in tl.segments],
        events=[
            EventModel(
                id=e.id, time=e.time, type=e.type, description=e.description, bodies=e.affected_bodies,
                from_regime=e.from_regime, to_regime=e.to_regime, pre=sample(e.pre_state), post=sample(e.post_state),
            )
            for e in tl.events
        ],
        t_end=tl.t_end,
        stop_reason=tl.stop_reason,
    )


def check_models(checks: list[Check]) -> list[CheckModel]:
    return [CheckModel(name=c.name, ok=c.ok, value=c.value, tolerance=c.tolerance, detail=c.detail) for c in checks]


def force_display(forces: list[ForceRecord], scene_size: float, min_frac: float = 0.06, max_frac: float = 0.55) -> tuple[list[ForceDisplay], float]:
    """One linear scale for the whole scene (N per metre of arrow), clamped between a minimum and a maximum length.

    The scale is set so the median force is drawn at a quarter of the scene; an
    arrow past the maximum is drawn capped (with a break mark), one below the
    minimum is drawn at the minimum. Its label always carries the true magnitude.
    """
    mags = [f.magnitude for f in forces if f.magnitude > 0]
    if not mags:
        return [ForceDisplay(force_id=f.id, length=0.0) for f in forces], 1.0
    n_per_m = float(np.median(mags)) / (0.25 * scene_size)
    lo, hi = min_frac * scene_size, max_frac * scene_size
    out = []
    for f in forces:
        raw = f.magnitude / n_per_m
        out.append(ForceDisplay(force_id=f.id, length=float(min(max(raw, lo if f.magnitude > 0 else 0.0), hi)), capped=raw > hi))
    return out, n_per_m
