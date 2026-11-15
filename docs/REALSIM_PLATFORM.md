# RealSim as a physics platform

RealSim's goal (from 12 Nov 2026): a complete AI-powered physics learning, problem-solving and
simulation platform, not a mechanics solver. This document describes how the platform is built, what
it can do today, and how to extend it. The live, authoritative status is the curriculum dashboard in
the app (the grid button in the top bar), which computes every status from the code and its tests.

## The rule that shapes everything

The AI interprets and teaches; code calculates. No number shown to a student comes from a language
model:

- values in a problem are spans of the student's text, parsed with their units;
- answers come from validated equations or from engines that check themselves;
- the AI picks a simulation or votes for a topic, and explains.

A numerical problem is still read and solved when the AI is unavailable.

## Layers

| Layer | Where | What it owns |
|---|---|---|
| Curriculum | `backend/curriculum/physics.txt`, `model.py` | Branches, chapters, sections, concepts, levels (school, undergraduate, advanced), simulation ideas |
| Quantities | `backend/quantities/` | Dimensions over the 7 SI bases, compound-unit parsing, constants (CODATA), 300+ named quantities with sign rules |
| Formula engine | `backend/formulas/` | Equations with typed variables; symbolic rearrangement for any unknown (SymPy); dimension checks; chaining; worked steps |
| Problem reader | `backend/formulas/reader.py`, `backend/llm.py` | Values from text, topic ranking, quantity assignment, the unknown; the AI only routes |
| 2D engines | `backend/engines/` | Optics, circuits, fields, pendulum, waves, orbits, gas: physics, self-checks, and a figure to draw |
| 3D families | `backend/families/`, `mechanics/`, `simulation/` | Incline and falling objects: event-driven simulation, the 3D lab, lessons, predictions |
| Teaching | `backend/teaching/` | Validated lesson actions, learning plans chosen by code |
| Capabilities | `backend/curriculum/capabilities.py` | Each section's status, computed |
| Frontend | `frontend/src/platform/`, `components/`, `three/` | Curriculum explorer, worked-solution view, engine lab, 3D workspace |

## What "supported" means

Statuses are ordered: planned < in development < implemented < tested < validated < fully integrated.

- A section's **equations** are *validated* only when every formula passes its dimensional-consistency
  check and its known-answer tests.
- A section has a **simulation** only if an engine or family lists it, and engines list only sections
  they really demonstrate (the field-map engine doesn't claim Gauss's law just because it uses it as a
  check).
- **Fully integrated** needs concept explanations and practice questions as well. No section has
  those yet, so no section is fully integrated.

## Validation

- **Formulas:** each has at least one known-answer example worked by hand; `tests/test_formulas.py`
  runs all of them and also proves the checkers catch a wrong formula (wrong dimensions, wrong
  coefficient).
- **Solutions:** every answer is substituted back into every equation used, the equations' stated
  conditions are checked on the final values (v < c, n₂ > n₁ ...), and alternatives (a second root) are
  reported, not hidden.
- **Reader:** 100 questions across the curriculum as regression tests. They were written as four
  sets in turn; the last, blind set scored 24/30 before its failures were fixed in general ways.
  That 80% is the honest estimate of first-try accuracy on unseen phrasing; the worked-solution view
  shows the reading and lets the student correct it and solve again.
- **Engines:** each run checks itself with independent physics (traced rays vs the lens equation;
  Kirchhoff's laws and power balance; Gauss's law; the elliptic-integral period; Kepler's third law;
  measured pressure with its statistical error vs kinetic theory). `tests/test_engines.py` runs every
  configuration.

## Adding to the platform

- **A formula:** add an `F(...)` entry to the right file in `backend/formulas/library/` with its
  variables (from `quantities/vocabulary.py`), section, kind, assumptions and at least one hand-worked
  example. Situation-specific formulas need `cues` (words that must appear in the problem).
- **A section or branch:** add lines to `backend/curriculum/physics.txt`.
- **A 2D engine:** a module in `backend/engines/` with a params model, a `solve` returning a `Figure`
  with checks, and an `ENGINE` entry in `registry.py`. The frontend draws any figure without changes.
- **A 3D family:** see `backend/families/falling.py` as the reference for a multi-body family.

## Known limits

- The reader handles one unknown per question and standard phrasing; unusual wording can be misread
  (shown, and correctable).
- Formula coverage is broad at school level and thinner at undergraduate level; advanced topics
  (Lagrangian mechanics, quantum field theory, general relativity beyond the Schwarzschild radius ...)
  are in the curriculum as *planned*.
- Concept explanations, practice questions and assessments are not written yet.
- Engines cover seven topics; most sections have a simulation idea recorded but no simulation.
