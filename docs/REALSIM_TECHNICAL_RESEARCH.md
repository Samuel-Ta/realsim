# RealSim technical research and decisions

*11 November 2026. Each decision records the problem, the choice, why, its limits, where it runs, whether it is already in the
project, and whether adding it is justified now. Versions are the ones installed.*

## 1. Educational foundations

| Source | What RealSim takes from it |
|---|---|
| Wieman, Adams & Perkins, "PhET: Simulations That Enhance Learning", *Science* 322 (2008); Podolefsky, Perkins & Adams on implicit scaffolding | Students learn by exploring a model with a few meaningful variables exposed; the interface itself guides (sliders with sensible ranges, immediate feedback), rather than long instructions. RealSim exposes each family's key parameters as sliders and shows consequences instantly, with the ghost of the previous run. |
| Ainsworth, multiple external representations (DeFT framework, 2006) | Several linked representations (object, vector diagram, graph, equation) help only when the links are explicit. RealSim keeps every representation fed by the same solution and highlights them together (lesson actions, panels, graph cursor). |
| Mayer, *Multimedia Learning* (coherence, signalling, temporal contiguity, segmenting) | Narration synchronised with the picture; signalling (highlight what is talked about); segmenting into short steps; no decorative clutter. This is why lessons are short steps with one visual each, and why glow is reserved for what is being explained. |
| Sweller, cognitive load theory | Reduce extraneous load: the view blend starts physical and adds diagram detail only on request or when the lesson needs it. |
| Black & Wiliam, formative assessment (1998); prediction–observation–explanation (White & Gunstone, 1992) | Ask the student to predict before observing, then check understanding afterwards. RealSim's prediction step comes before the motion; the understanding check comes after. |
| Halloun & Hestenes; the Force Concept Inventory | Common misconceptions (heavier objects fall faster; motion needs a force) are well documented; a question analysis should name the likely misconception so the lesson can confront it. |

RealSim takes these **principles**, not PhET's code, assets or look.

## 2. Scientific computing

| Tool | Problem | Decision | Limits | Where | In project? |
|---|---|---|---|---|---|
| NumPy 2.5 | arrays, linear algebra | **keep** (core) | none relevant | backend | yes |
| SciPy 1.18 | ODEs, LP, optimisation | **keep**: `solve_ivp` (DOP853, events) for timelines; `linprog` (HiGHS) for equilibrium bounds | events need care at t₀ (handled by a guard) | backend | yes |
| SymPy | symbolic algebra, calculus | **defer**: needed for the mathematics engine (derivatives, integrals, solving) and for symbolic checks of worked steps; not needed for the first slice | slow for large expressions; output needs formatting | backend | no |
| JAX | autodiff, vectorised/GPU numerics | **not justified now**: workloads are small ODEs and LPs that SciPy solves in milliseconds | large dependency; GPU setup | backend | no |
| RDKit | molecules, conformers | **defer to the chemistry engine** (molecule shapes): VSEPR geometries for the teaching cases are standard and can be tabulated; RDKit becomes worthwhile for arbitrary molecules | heavy binary dependency; conformers ≠ dynamics | backend | no |
| Web Workers / WASM / WebGPU | heavy browser computation | **not needed yet**: the browser only interpolates timelines; physics runs on the server | — | frontend | no |

**Principle:** scientific computation stays in the backend (Python), where it is tested; the browser reads results.

## 3. Visualization and notation

| Tool | Problem | Decision | Why / limits | In project? |
|---|---|---|---|---|
| three 0.187 + react-three-fiber 9.8 + drei 10.7 | real-time 3D | **keep** as the 3D foundation | stable versions matching React 19.3; R3F v10 alpha avoided | yes |
| @react-three/postprocessing 3.2 + postprocessing 6.39 | bloom, DOF, tone mapping | **keep**, without N8AO (crashes on three r187; re-test before reintroducing) | cost on weak GPUs → quality tiers | yes |
| KaTeX 0.19 | equations | **keep** instead of MathJax: synchronous, fast, already used for the glass panels; MathJax's accessibility extras (speech, MathML exploration) are a later upgrade if accessibility testing shows the need | KaTeX covers the LaTeX subset used | yes |
| Hand-written SVG graphs | 2D graphs synced with the 3D clock | **choose this** over Plotly.js (≈3.5 MB, heavy for one line chart) and D3 (worth it for axes/scales at scale): the project already draws SVG plots by hand (`TrajectoryPlot`), graphs are simple x–y series with a moving cursor | adopt `d3-scale`/`d3-shape` only if graph types multiply | yes (pattern) |
| Blender 4.5 (installed) + glTF/GLB | detailed apparatus, molecules, cells | **use selectively** for assets that are detailed and static (pulleys, supports, lab apparatus, cell parts); procedural geometry for anything whose shape follows the physics | asset size; scripted generation keeps it reproducible | available, unused |

## 4. Testing

| Tool | Use | In project? |
|---|---|---|
| pytest 9.2 | every solver against hand calculations and invariants (energy, balance, residuals, frame-rate independence) | yes, 358 tests |
| Vitest 5.1 | TypeScript pure modules: timeline sampler, lesson validator, visual truth contract, view blend | yes, 14 tests |
| Playwright (playwright-core, real Chrome) | user workflows, screenshots, phone width, quality tiers, playback controls | yes, as scripts |

## 5. Decisions for the first slice (falling objects)

- **Model:** quadratic air drag, F = ½·ρ·C<sub>d</sub>·A·v², a standard model for a falling ball at everyday speeds (Reynolds numbers of 10³–10⁵, where C<sub>d</sub> ≈ 0.47 for a sphere). Assumptions stated in the scene: still air at sea-level density (1.225 kg/m³), no buoyancy, no spin.
- **Validation:** in vacuum, t = √(2h/g) exactly; with drag, terminal speed v<sub>t</sub> = √(2mg/(ρC<sub>d</sub>A)) and the closed form v(t) = v<sub>t</sub>·tanh(g·t/v<sub>t</sub>); energy including the work done by drag.
- **Representations:** the 3D drop (two balls in a vacuum tube, two in air), force ribbons whose length follows the drag at each moment, a velocity–time graph linked to the clock, equations in panels.
- **No new dependencies.**
