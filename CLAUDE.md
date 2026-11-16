# RealSim — project brief for Claude Code

**Tagline:** Where textbook physics meets the real world.
**Hackathon:** STEM2Connect AI Hackathon (Devpost). Deadline: 22 Nov 2026. Aim to submit 21 Nov.
**Builder:** Samuel (mechanical engineering student; strong in Python, NumPy, SciPy, ROS2, C++). Explain web/frontend decisions briefly — that is the least familiar area.

## What RealSim does
1. **Predict** — student types a physics problem in plain English. An LLM extracts the model and parameters as structured JSON. The app draws the theoretical trajectory from the equations of motion.
2. **Record** — student uploads a phone video of the real experiment.
3. **Compare** — the backend tracks the ball in every frame, calibrates pixels to meters using a ruler in the shot, and overlays the measured path on the predicted one.
4. **Investigate** — an LLM explains the gap between theory and measurement, using ONLY the measured values, their uncertainties and the experiment's known limitations.

**RealSim 2 (from 11 Nov, branch `realsim2`; plan: `~/.claude/plans/read-claude-md-set-up-velvet-ocean.md`):** the main experience needs no video. A student types any statics or dynamics problem; a two-stage reader picks a problem family and reads its values (checked against the text); the physics engine solves it; a 3D lab shows it and Luna (the tutor: a patchwork cat on a felt moon, `frontend/src/three/luna.tsx`; name in `frontend/src/tutor.ts`) teaches it. Three engines, never mixed: **physics** (`backend/mechanics`, `backend/simulation`, `backend/families`) owns every number; **visualization** (`frontend/src/three`) only draws the scene graph; **teaching** (`backend/teaching`, `frontend/src/teaching`) only chooses declarative actions, validated in code. The incline is the reference family; others (cables, beam, pulley, pendulum, projectile) reuse it. The video comparison above stays as an optional section for projectiles.

## Non-negotiable rules
- **Physics is deterministic code, never the LLM.** Trajectories, tracking, fitting, g, v0 and uncertainties are computed with equations and NumPy/SciPy. The LLM only (a) parses problems into parameters and (b) explains results.
- **Simulation and measurement are independent modules.** The model never adjusts measurements; measurements never tune the model. They meet only in the comparison step. Any prediction that uses a *measured* input must be labeled as such in the UI.
- **Uncertainty must be computed, never assumed.** Combine: calibration error (ruler pixel length ± reading error, propagated), fit error (`scipy.optimize.curve_fit` covariance), and trial-to-trial spread (repeat runs). If data cannot support a tight uncertainty, say so.
- **The AI investigator must not invent causes.** Give it measured values, uncertainties and setup limitations; it ranks plausible causes and suggests the next trial. Prompt must forbid stating a cause as fact without evidence.
- **Number provenance (RealSim 2):** every number on screen is an input (validated Spec), a physics result (the Solution) or a visual value (display scale), never something the renderer or the LLM computed. Lessons reference ids; they can't carry values.
- **The LLM provider sits behind one module** (`backend/llm.py`) so it can be swapped if the hackathon rules require a specific model/API. Keys come from `.env`, never committed.

## Physics reference
- Horizontal launch from table height h with speed v0: x(t) = v0·t, y(t) = h − ½·g·t²
- Ramp launch, naive (sliding, wrong for a rolling ball): v0 = √(2·g·h_r)
- Ramp launch, rolling solid sphere: v0 = √((10/7)·g·h_r) — ≈15% slower. This discrepancy is a planned demo moment.
- Use SI units everywhere internally. y axis: up is positive in physics code; convert from image coordinates (down is positive) at the tracking boundary only.

## Stack
- `frontend/` — Vite + React + TypeScript. Trajectories drawn on canvas/SVG straight from the equations (no physics engine).
- `backend/` — Python 3.11+, FastAPI.
  - `physics.py` — theoretical model (pure functions)
  - `tracking.py` — OpenCV color tracking (HSV threshold → largest contour → centroid), per-frame timestamps from video FPS
  - `calibration.py` — pixel-to-meter from a ruler of known length in the plane of motion
  - `analysis.py` — curve fitting + uncertainty
  - `llm.py` — problem reader + investigator (structured output)
  - `api.py` — endpoints
- `backend/tests/` — pytest.
- `samples/` — real experiment videos and synthetic test videos.

## Testing approach
- Unit-test physics functions against hand-calculated values.
- **Synthetic videos:** generate a video of a colored circle following a known parabola (known g, v0, fps, pixel scale, optional noise/blur). The tracking + analysis pipeline must recover the known values within the reported uncertainty. This is the main proof that the measurement is trustworthy.
- After UI changes, open the app in the browser (Playwright MCP) and check the main flow works.

## Commands
- Backend: `cd backend && uvicorn api:app --reload`
- Tests: `cd backend && pytest -q`
- Frontend: `cd frontend && npm run dev`

## Milestones
1. Nov 1–5: problem reader (LLM → JSON) + simulation drawn in the browser + clean UI
2. Nov 6–10: video upload, color tracking, calibration, measured path overlaid on prediction
3. Nov 11–13: curve fitting for g and v0 with real uncertainty
4. Nov 14–15: AI investigator + follow-up questions
5. Nov 16–17: polish, deploy, record clean experiment videos
6. Nov 18–20: demo video + Devpost write-up
7. Nov 21: submit

## Working style
- Plan before large changes; keep changes small and testable; run tests before saying something works.
- Commit after each working step with a clear message.
- Keep the demo story in mind: predict → record → overlay → investigate.
