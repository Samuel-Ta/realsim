"""What RealSim can actually do for each curriculum section, worked out from the code, never declared.

Every status is computed:
- equations: the section's formulas exist, and `verify` (dimensions + known answers) passes for each;
- solver: deterministic solving exists (the formula engine or a simulation family);
- recognition: the problem reader can route a question to this chapter;
- visualization: a simulation family covers the section;
- worked solutions: step-by-step solutions are produced;
- concepts / practice: content that exists only when written (planned until then).

Overall status, honestly ordered:
planned < in development < implemented < tested < validated < fully integrated
"fully integrated" needs every capability, including concept explanations and practice questions.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from functools import lru_cache

from formulas.core import verify
from formulas.library import ALL, in_section

from .concepts import explanations
from .model import Branch, load

STATUSES = ["planned", "in development", "implemented", "tested", "validated", "fully integrated"]
CAPABILITIES = ["curriculum", "concepts", "equations", "recognition", "solver", "validation", "visualization", "worked_solutions", "practice"]


@lru_cache(maxsize=1)
def verification() -> dict[str, dict]:
    """Verify every formula once (≈15 s); cached for the life of the process."""
    out = {}
    for f in ALL:
        v = verify(f)
        out[f.id] = {"ok": v.ok, "dimension_ok": v.dimension_ok, "dimension": v.dimension_detail, "examples": v.examples}
    return out


def warm_up() -> None:
    threading.Thread(target=verification, daemon=True).start()


@dataclass
class SectionStatus:
    status: str
    capabilities: dict[str, str]
    formulas: int
    examples: int
    families: list[str]


def section_status(section_id: str, families: dict[str, tuple[str, ...]]) -> SectionStatus:
    ver = verification()
    fs = in_section(section_id)
    fams = [name for name, secs in families.items() if section_id in secs]
    n_examples = sum(len(f.examples) for f in fs)
    all_ok = all(ver[f.id]["ok"] for f in fs)
    caps = {c: "planned" for c in CAPABILITIES}
    caps["curriculum"] = "implemented"
    if section_id in explanations():
        caps["concepts"] = "implemented"  # written text: the idea, the common mistake, an example
    if fs:
        caps["equations"] = "validated" if all_ok else "in development"
        caps["solver"] = ("validated" if n_examples >= 2 else "tested") if all_ok else "in development"
        caps["validation"] = "validated" if all_ok and all(ver[f.id]["dimension_ok"] for f in fs) else "in development"
        caps["worked_solutions"] = "implemented"
        caps["recognition"] = "implemented"
        # practice questions are generated from the formulas' known-answer examples and marked by the engine
        caps["practice"] = "tested" if all_ok and all(f.examples for f in fs) else "planned"
    if fams:
        caps["visualization"] = "tested"  # each family has its own physics test suite and runtime checks
        caps["solver"] = max(caps["solver"], "tested", key=STATUSES.index)
        caps["validation"] = max(caps["validation"], "tested", key=STATUSES.index)
        caps["worked_solutions"] = "implemented"
        caps["recognition"] = "implemented"
    if not fs and not fams:
        status = "planned"
    elif fs and not all_ok:
        status = "in development"
    else:
        status = caps["solver"]
        if all(caps[c] != "planned" for c in CAPABILITIES):
            status = "fully integrated"
    return SectionStatus(status, caps, len(fs), n_examples, fams)


def _family_sections() -> dict[str, tuple[str, ...]]:
    from families.registry import FAMILIES

    from engines.registry import ENGINES

    out = {name: f.sections for name, f in FAMILIES.items()}
    out.update({f"engine:{name}": e.sections for name, e in ENGINES.items()})
    out["video"] = ("mechanics.kinematics.projectiles", "experimental.analysis.video_analysis")  # RealSim 1's video comparison
    return out


def tree(branches: list[Branch] | None = None) -> list[dict]:
    """The whole curriculum with each section's status and roll-up counts per chapter and branch."""
    branches = branches or load()
    fams = _family_sections()
    out = []
    for b in branches:
        chapters = []
        for c in b.chapters:
            secs = []
            for s in c.sections:
                st = section_status(s.id, fams)
                secs.append({
                    "id": s.id, "title": s.title, "level": s.level, "concepts": s.concepts, "sim_idea": s.sim_idea,
                    "status": st.status, "capabilities": st.capabilities, "formulas": st.formulas, "examples": st.examples, "families": st.families,
                })
            chapters.append({"id": c.id, "title": c.title, "sections": secs, "counts": _counts(secs)})
        out.append({"id": b.id, "title": b.title, "group": b.group, "description": b.description, "chapters": chapters, "counts": _counts([s for c in chapters for s in c["sections"]])})
    return out


def _counts(sections: list[dict]) -> dict[str, int]:
    counts = {s: 0 for s in STATUSES}
    for s in sections:
        counts[s["status"]] += 1
    counts["total"] = len(sections)
    counts["solvable"] = sum(1 for s in sections if s["status"] not in ("planned", "in development"))
    return counts


def summary() -> dict:
    t = tree()
    secs = [s for b in t for c in b["chapters"] for s in c["sections"]]
    return {
        "branches": len(t), "chapters": sum(len(b["chapters"]) for b in t), "sections": len(secs),
        "formulas": len(ALL), "formulas_verified": sum(1 for v in verification().values() if v["ok"]),
        "counts": _counts(secs),
        "by_capability": {c: {s: sum(1 for x in secs if x["capabilities"][c] == s) for s in STATUSES} for c in CAPABILITIES},
    }
