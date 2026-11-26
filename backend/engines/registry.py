"""All 2D engines, by name."""

from . import circuits, fields, gas, optics, orbits, oscillations, textbook_mech, waves, worlds
from .base import Engine

ENGINES: dict[str, Engine] = {e.name: e for e in (optics.ENGINE, circuits.ENGINE, fields.ENGINE, oscillations.ENGINE, waves.ENGINE, orbits.ENGINE, gas.ENGINE, textbook_mech.PROJECTILE, textbook_mech.ATWOOD, textbook_mech.BALLISTIC, worlds.ENGINE)}


def describe() -> list[dict]:
    return [
        {
            "name": e.name,
            "title": e.title,
            "description": e.description,
            "sections": list(e.sections),
            "defaults": e.params().model_dump(),
            "sliders": [s.__dict__ for s in e.sliders],
            "choices": {k: [list(c) for c in v] for k, v in e.choices.items()},
            "choice_labels": e.choice_labels,
            "presets": [{"label": label, "params": params} for label, params in e.presets],
        }
        for e in ENGINES.values()
    ]
