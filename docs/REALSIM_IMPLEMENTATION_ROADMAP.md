# RealSim implementation roadmap

*11 November 2026. Submission target: 21 November 2026.*

The master specification describes a platform spanning every PhET subject. That is the architecture's direction, not ten
days of work. This roadmap builds **reusable foundations through complete, tested vertical slices**, and marks honestly
what is done, in progress, or later.

## Milestone 1: the question-to-understanding slice (in progress)

*"Why does a heavier object not necessarily fall faster than a lighter object?"*

| Step | What | Contract |
|---|---|---|
| 1 | The reader returns a **QuestionAnalysis**: subject, topic, question type (conceptual / numerical), given, unknowns, likely misconception, clarification needed | `QuestionAnalysis` (Pydantic + TS) |
| 2 | Code chooses a **LearningPlan**: for a conceptual question with a known misconception, *predict → compare → explain → check* | `LearningPlan` |
| 3 | A **falling-objects family**: two balls in a vacuum tube and two in air, same size, different masses; quadratic drag; landing events | multi-body timeline |
| 4 | **Time-varying forces** in the timeline (drag grows with speed) | scene graph 1.3: per-sample force vectors |
| 5 | A **velocity–time graph** linked to the playback clock | `GraphDefinition` |
| 6 | A **lesson** (prediction, comparison, why: a = g − D/m) and an **understanding check** afterwards (the hammer and feather on the Moon) | lesson + `predictions[1]` |
| 7 | Tests: vacuum fall time, terminal speed, the tanh solution, energy with drag work, reader routing for conceptual questions; Playwright on the full flow | pytest, Vitest, Playwright |

## Milestone 2: second mechanics family on the same contracts (12–14 Nov)

Projectile motion (any angle, optional drag) with position and velocity graphs, linked to the existing real-video check.

## Milestone 3: prove the architecture beyond mechanics (14–17 Nov)

One engine with a **different renderer and teaching approach**, chosen for value per day:

- **DC circuits** (nodal analysis, a linear solve; an interactive 2D schematic; current and voltage measurements), or
- **wave interference** (superposition of two sources; a 2D field shader; amplitude and phase sliders).

The remaining representative simulations from the specification (molecule shapes, membrane transport) are designed in the
capability registry but scheduled after the hackathon.

## Milestone 4: ship (17–21 Nov)

Code-splitting (load 3D and KaTeX lazily), accessibility pass (keyboard, reduced motion, colour-independent cues), Docker
build and deployment, demo recording, Devpost write-up, submission.

## Capability registry (current)

| Topic | Model | Validated | Visual | Interactions | Explanation | Graphs | Assessment | Status |
|---|---|---|---|---|---|---|---|---|
| Incline, friction, rolling | ✓ | ✓ | ✓ | ✓ | ✓ | – | prediction | **complete except graphs** |
| Falling objects, air resistance | in progress | | | | | | | **milestone 1** |
| Projectile motion | physics exists | ✓ (video) | 2D only | ✓ | ✓ | trajectory | – | partial |
| Static equilibrium (cables, beams) | engine ✓ | engine ✓ | – | – | – | – | – | engine only |
| Pulley, pendulum, springs | engine ✓ | engine ✓ | – | – | – | – | – | engine only |
| Circuits, waves, chemistry, biology, maths, earth & space | – | – | – | – | – | – | – | later |

A topic is called *supported* only when every column is done.

## Risks

- **Scope**: protect milestone 1's quality before starting milestone 3.
- **Local AI speed**: conceptual routing adds one more decision to the reader; keep prompts small; Claude for the demo if available.
- **Frontend generalisation**: moving from one body to many must not regress the incline (Playwright suite guards it).
