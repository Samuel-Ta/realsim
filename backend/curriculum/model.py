"""The curriculum's data model, and the parser for its plain-text source (curriculum/physics.txt).

Format, one item per line:
    == branch_id | Branch title | group | description
    -- chapter_id | Chapter title
    *  section_id | Section title | level | concept; concept; ... | simulation idea (optional)
Levels: S school (GCSE, IGCSE, A-level, CBSE, AP), U undergraduate, A advanced/postgraduate.
Ids join into paths: "mechanics.kinematics.suvat". Lines starting with # are comments.
"""

from dataclasses import dataclass, field
from pathlib import Path

LEVELS = {"S": "school", "U": "undergraduate", "A": "advanced"}


@dataclass
class Section:
    id: str  # full path
    title: str
    level: str
    concepts: list[str]
    sim_idea: str = ""


@dataclass
class Chapter:
    id: str
    title: str
    sections: list[Section] = field(default_factory=list)


@dataclass
class Branch:
    id: str
    title: str
    group: str
    description: str
    chapters: list[Chapter] = field(default_factory=list)


class CurriculumError(ValueError):
    pass


def parse(text: str) -> list[Branch]:
    branches: list[Branch] = []
    seen: set[str] = set()
    for n, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        tag, _, rest = line.partition(" ")
        parts = [p.strip() for p in rest.split("|")]
        if tag == "==":
            if len(parts) < 3:
                raise CurriculumError(f"line {n}: a branch needs id | title | group")
            branches.append(Branch(parts[0], parts[1], parts[2], parts[3] if len(parts) > 3 else ""))
            path = parts[0]
        elif tag == "--":
            if not branches:
                raise CurriculumError(f"line {n}: chapter before any branch")
            b = branches[-1]
            b.chapters.append(Chapter(f"{b.id}.{parts[0]}", parts[1]))
            path = b.chapters[-1].id
        elif tag == "*":
            if not branches or not branches[-1].chapters:
                raise CurriculumError(f"line {n}: section before any chapter")
            ch = branches[-1].chapters[-1]
            if len(parts) < 4 or parts[2] not in LEVELS:
                raise CurriculumError(f"line {n}: a section needs id | title | S/U/A | concepts")
            sec = Section(f"{ch.id}.{parts[0]}", parts[1], LEVELS[parts[2]], [c.strip() for c in parts[3].split(";") if c.strip()], parts[4] if len(parts) > 4 else "")
            ch.sections.append(sec)
            path = sec.id
        else:
            raise CurriculumError(f"line {n}: unknown line {raw!r}")
        if path in seen:
            raise CurriculumError(f"line {n}: {path} appears twice")
        seen.add(path)
    return branches


def load() -> list[Branch]:
    return parse((Path(__file__).parent / "physics.txt").read_text(encoding="utf-8"))
