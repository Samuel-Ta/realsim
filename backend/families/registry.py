"""All problem families RealSim can solve, by name."""

from . import falling, incline
from .base import Family

FAMILIES: dict[str, Family] = {f.name: f for f in (incline.FAMILY, falling.FAMILY)}


def get(name: str) -> Family:
    try:
        return FAMILIES[name]
    except KeyError:
        raise KeyError(f"RealSim has no problem family {name!r}") from None


def describe() -> list[dict]:
    """For the API: names, descriptions, examples and the inputs (for sliders)."""
    return [
        {
            "name": f.name,
            "title": f.title,
            "description": f.description,
            "examples": list(f.examples),
            "defaults": f.params().model_dump(),
            "fields": [
                {"id": x.id, "label": x.label, "unit": x.unit, "min": x.min, "max": x.max, "step": x.step, "choices": [list(c) for c in x.choices], "group": x.group}
                for x in f.fields
            ],
        }
        for f in FAMILIES.values()
    ]
