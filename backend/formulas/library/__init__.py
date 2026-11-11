"""Every formula RealSim knows, by id and by curriculum section."""

from ..core import Formula, FormulaError
from . import applied, electromagnetism, light_modern, matter_waves, mechanics, thermal

ALL: list[Formula] = [*mechanics.FORMULAS, *matter_waves.FORMULAS, *thermal.FORMULAS, *electromagnetism.FORMULAS, *light_modern.FORMULAS, *applied.FORMULAS]


def _index() -> dict[str, Formula]:
    out: dict[str, Formula] = {}
    for f in ALL:
        if f.id in out:
            raise FormulaError(f"formula id {f.id!r} used twice")
        out[f.id] = f
    return out


BY_ID: dict[str, Formula] = _index()


def in_section(section_id: str) -> list[Formula]:
    """Formulas for a section, or for every section under a chapter or branch id."""
    return [f for f in ALL if any(s == section_id or s.startswith(section_id + ".") for s in f.sections)]
