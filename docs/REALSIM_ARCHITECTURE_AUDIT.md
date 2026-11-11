# RealSim architecture audit

*Branch `realsim2`, 11 November 2026. Sources: the repository, `docs/RealSim-how-it-works.pdf`, and the installed dependencies.*

## 1. What RealSim is today

RealSim turns a typed mechanics problem into a solved, narrated, interactive 3D explanation, and keeps an optional
video check for projectiles. It is a vertical slice of the product the master specification describes: the question →
understanding → simulation → explanation → experiment loop works end to end, but for **one problem family (the incline)**.

```
question ─► problem reader (LLM, 2 stages, numbers grounded in the text)
          ─► family solver (deterministic physics engine) ─► scene graph (physical · visual · educational · timeline · checks)
          ─► 3D lab (visualization engine) + lesson player / Buddy (teaching engine)
```

## 2. Architecture as built

| Layer | Where | What it does | State |
|---|---|---|---|
| Problem reader | `backend/llm.py` (`read_problem`, `ground_spec`) | stage 1 picks a family or "unsupported"; stage 2 fills that family's typed spec; every number is checked against the text; yes/no claims (frictionless) checked too | working (local qwen2.5:3b, or Claude) |
| Physics core | `backend/mechanics/` | vectors, quaternions, frames; forces and moments; equilibrium with SVD rank diagnosis and a feasible-set verdict (LP); single-contact Coulomb decisions; generalized coordinates; constraints with Lagrange multipliers | working, unit-tested |
| Simulation | `backend/simulation/` | event-driven timelines (integrator restarted at every event), Hermite/SLERP interpolation, validation checks, the scene graph schema (v1.2) and its export | working |
| Families | `backend/families/` | the incline (block/ball, static/kinetic/rolling/slipping, stops, grips, threshold search, worked steps with TeX, lesson, prediction, ghost comparison) | 1 family |
| Teaching | `backend/teaching/` | declarative action language with clocks and a validator (no field can change physics); code-written lessons; AI lessons with guards (`ask.py`) | working |
| API | `backend/api.py` | `/api/problem`, `/api/solve` (versioned, ghost card), `/api/families`, `/api/lesson/ask`, plus the RealSim 1 video endpoints | working |
| Visualization | `frontend/src/three/` | "Living Physics": 6 visual modes, 4 environments, PBR materials, force ribbons, Dimensional Reveal decomposition, glass equation panels (KaTeX), trails/particles/contact activity, cinematic event-aware camera, Buddy orb, DOF/bloom, quality tiers; a visual truth contract | working, incline-specific in places |
| Lab UI | `frontend/src/components/Lab.tsx`, `LessonPlayer.tsx` | problem box, stage, playback, view blend, sliders, regime/ghost cards, worked solution, lesson, prediction, questions by voice or typing | working |
| Video check | `backend/{tracking,calibration,camera,analysis,comparison}.py`, `components/VideoLab.tsx` | track a real throw, fit with an honest error budget, compare, investigate | working (RealSim 1) |

Tests: 358 backend (pytest), 14 frontend (Vitest), Playwright end-to-end scripts (lesson, prediction, ghost, AI read and ask, phone width, quality tiers, scrub/step/reverse).

## 3. Contracts that must be preserved

1. **Physics is deterministic code.** The LLM only reads problems and chooses how to explain.
2. **Number provenance.** Every number on screen is an input, a solver result, or a labelled visual value. Lessons reference ids; they carry no values.
3. **Three engines, one contract.** Physics owns values; visualization only draws the scene graph; teaching only chooses validated actions.
4. **The scene graph's layers stay separate** (physical, visual, educational, timeline, checks), with a schema version mirrored in TypeScript.
5. **Event-driven timelines read by time**, never by frame: identical states at 30/60/120 fps; no interpolation across events.
6. **Validation on every solution** (energy, balance, contact, residuals); a failed check is shown, never hidden.
7. **The visual truth contract**: physics records are frozen in the browser; arrow direction and labels come only from records; every visual element documents what it encodes.
8. **The LLM behind `llm.py`**, keys only in `.env`.
9. **N8AO stays out** until a compatible version is reproduced and tested (it crashes with three r187).

## 4. Capabilities against the master specification

| Spec system | Today | Gap |
|---|---|---|
| 7.1 Question understanding | family + values + grounding; "unsupported" with a reason | no explicit `QuestionAnalysis` (subject, topic, question type, unknowns, misconceptions, clarification); conceptual questions ("why…?") have no path |
| 7.2 Learning strategy | one fixed strategy per family (lesson + prediction) | no strategy choice (conceptual vs numerical, comparison, misconception correction) |
| 7.3 Simulation planning | the family's `from_spec` → params | no explicit `LearningPlan` linking strategy to representations |
| 7.4 Simulation core | strong for mechanics | single-body timelines; forces constant within a regime (no time-varying force records) |
| 7.5 Domain engines | mechanics only | no chemistry, biology, maths, earth & space engines |
| 7.6 Visualization | 3D stage, labels, panels | no 2D graph component linked to the clock; scenes assume one slope and one body |
| 7.7 Interactions | sliders, playback, camera | no direct manipulation (drag objects), no component building |
| 7.8 Measurement & experiment | ghost comparison, regime card | no graphs, no data table, no experiment history |
| 7.9 Explanation | worked steps + lesson + AI answers, all grounded | adequate for mechanics |
| 7.10 Assessment | one prediction before the motion | no understanding check afterwards |

## 5. Technical debt and risks

- **Incline-specific frontend code**: `Body` assumes one dynamic body with id `body`; annotations assume a slope; contact effects assume one contact. Must become scene-driven before more families.
- **Time-varying forces**: `ForceRecord` holds one vector per regime. Drag, springs and tension in transients need per-sample force values.
- **Bundle size**: ~1.7 MB minified (three, drei, postprocessing, KaTeX). Needs code-splitting before deployment.
- **Local AI latency**: 10–90 s per call on this laptop; acceptable for a demo, not for students. Claude is faster and better but costs.
- **Deployment** never tested (Docker image unbuilt).
- **Breadth risk**: the specification spans all PhET subjects. Ten days remain to the 21 Nov submission. Breadth must come from reusable engines and contracts, not from many shallow scenes.

## 6. Smallest set of changes for the question-to-visual workflow

1. A `QuestionAnalysis` produced by stage 1 of the reader (subject, topic, question type, given, unknowns, misconceptions, clarification) and shown to the student.
2. A `LearningPlan` chosen by code from the analysis (strategy, representations, prediction, understanding check).
3. Multi-body timelines and **time-varying force samples** in the scene graph (schema 1.3).
4. A **graph definition** in the educational layer, drawn by a 2D component synchronised with the playback clock.
5. A scene-driven frontend for several bodies (no hard-coded `body`).
6. An **understanding check** after the lesson.

These are additive to the existing contracts; nothing is replaced. The first vertical slice that exercises all six is the
milestone question *"Why does a heavier object not necessarily fall faster than a lighter object?"* (see the roadmap).

## 7. Recommended order

1. The six changes above, through the falling-objects slice (mechanics, conceptual question, comparison, graph, check).
2. Projectile motion on the same contracts (reuses the video check).
3. One non-mechanics engine with a different renderer, to prove the architecture generalises (DC circuits or wave interference).
4. Deployment, performance (code-splitting), accessibility pass, demo.
