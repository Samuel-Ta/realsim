"""Written concept explanations, one per curriculum section: the idea, the common mistake, an example.

They live as plain text in curriculum/explanations/*.txt so they can be read, reviewed and corrected
like any other source. Each block: "@ section.id", then lines "idea:", "watch:", "example:".
They are written text, not generated at runtime.
"""

from functools import lru_cache
from pathlib import Path

FIELDS = ("idea", "watch", "example")


class ExplanationError(ValueError):
    pass


def parse(text: str, source: str = "") -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    current: str | None = None
    for n, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("@"):
            current = line[1:].strip()
            if current in out:
                raise ExplanationError(f"{source}:{n}: {current} explained twice")
            out[current] = {}
            continue
        key, sep, value = line.partition(":")
        if current is None or not sep or key not in FIELDS:
            raise ExplanationError(f"{source}:{n}: expected one of {FIELDS} after an '@ section' line, got {raw!r}")
        if key in out[current]:
            raise ExplanationError(f"{source}:{n}: {current} has two '{key}' lines")
        out[current][key] = value.strip()
    for sid, fields in out.items():
        missing = [f for f in FIELDS if not fields.get(f)]
        if missing:
            raise ExplanationError(f"{source}: {sid} is missing {missing}")
    return out


@lru_cache(maxsize=1)
def explanations() -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    for path in sorted((Path(__file__).parent / "explanations").glob("*.txt")):
        for sid, fields in parse(path.read_text(encoding="utf-8"), path.name).items():
            if sid in out:
                raise ExplanationError(f"{path.name}: {sid} is already explained in another file")
            out[sid] = fields
    return out
