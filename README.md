# RealSim

**Ask why. See it happen.**

**Track: Education** · STEM2Connect AI Hackathon 2026

RealSim answers students' why and how questions in physics with experiments. A student types a question in their own words;
Dr. Toby, a cat scientist in a lab coat, answers with a short narrated 3D film, then hands them the experiment as a live lab to
change. Every number in a film or a lab comes from RealSim's physics engine, never from the AI.

## What a student can do

- **Ask why, or how.** The home page is one question box. RealSim answers in one of three ways:
  - **A ready-made film, cut for the question.** Twelve narrated films cover the common questions (*Why does a pendulum keep
    perfect time?*, *Why don't satellites fall down?*, *Why does a balloon shrink in the freezer?* …). The AI picks the film and
    the scenes that answer the question and rewrites Dr. Toby's lines around it; code checks every line (story order, short, no
    numbers) and keeps the film's own line wherever a rule is broken (`backend/explain.py`).
  - **A new film, built for the question.** Questions about doing something on other worlds ("How high could I jump on the
    Moon?", "Why is my weight different on other planets?", "Would a pendulum clock work on Mars?") get a film made for them:
    four stations on a desk, each topped by its world, running the same experiment side by side (weigh a block, drop a ball,
    swing a pendulum, or jump). Code reads the question, the worlds engine computes every number from NASA's data, and the
    lines are fixed templates filled with those numbers; the AI writes none of them (`backend/builder.py`,
    `backend/engines/worlds.py`, `frontend/src/shorts/worldsShort.tsx`).
  - **A "what if" film.** Questions about changing one thing in a lab ("What happens to a pendulum if the string is
    longer?", "What if you heat the gas?", "What if the bullet is faster?") get a film in that lab's own 3D scene, showing
    three setups one after another. The engine runs each setup and checks itself; the lines are templates filled with its
    numbers (`backend/builder.py`, `frontend/src/shorts/whatIf.ts`). Seven labs: pendulum, pulley, gas, orbits, lens,
    ballistic pendulum, string.
  - **A film made from scratch, for any other question** ("How does a TV work?", "How does a microwave heat food?"). The
    film director (`backend/director.py`, `frontend/src/shorts/directed.tsx`) looks the topic up on Wikipedia, and the AI
    plans 4 to 7 shots from RealSim's 3D kit: show an object, cut it open into labelled parts, particles flowing, a wave
    travelling, a beam of light, a dive into its tiny parts, a glow, a spin. The AI writes a plan, never code or numbers;
    code checks and repairs it, and the 3D scene is built from it, with free low-poly models from Poly Pizza when a key
    is set. The film credits Wikipedia and links the closest lab.
  - **A plain answer.** If no film can be made (no AI available), Dr. Toby answers in a few plain sentences (any sentence
    with a number or a unit is removed) and points to the closest lab.
- **Ask it like you'd ask a teacher.** Type a problem in plain English ("A 2 kg block sits on a 30° ramp…"). A two-stage reader
  picks the kind of problem and reads its values, checked against the text; the physics engine solves it; a 3D lab shows it,
  with the forces drawn to scale, and a step-by-step lesson walks through the solution.
- **Open a lab.** Pendulum, lenses and mirrors, electric fields, standing waves on a string, orbits, a gas in a cylinder,
  projectiles, an Atwood machine, a ballistic pendulum, circuits, a block on a ramp, the coin and feather in a vacuum tube, and
  the same experiment on ten worlds. Move a slider and the experiment changes in front of you, driven by the engine's numbers:
  the film's own scene where it can show the setup (the pendulum, lens, gas, fields, waves, orbits, Atwood, ballistic and worlds
  labs), and otherwise the engine's own
  3D figure (projectiles and circuits).
- **Press "Explain it".** Each lab has a short explainer film in the style of a science channel: real-looking objects cut open
  on a desk, glowing physics drawn on top, a moving camera with close-ups, big captions a few words at a time, and Dr. Toby
  narrating with a natural voice. The explainers teach the idea first and keep the numbers out of the narration. Titles include
  *Why a pendulum keeps perfect time*, *Why a lens turns the world upside down*, *How a bulb lights up instantly*, *Why a balloon
  shrinks in the freezer*, *Why a block suddenly slides* and *The coin and the feather*.
- **Explore the curriculum.** Sections with formulas, a calculator, the simulation, questions and practice problems.
- **Measure a real experiment (the video lab).** Film a ball rolling off a table on a phone; RealSim tracks it, measures g and the
  launch speed with honest uncertainties, compares them with the prediction, and an AI investigator, limited to the evidence,
  suggests what explains any gap. Details below.

## The rule that keeps it trustworthy

**Physics is deterministic code, never the AI.** Every number on screen is an input the student gave, a result from the physics
engine, or a display scale. The AI reads problems, chooses what to say and which fixed drawing actions to use, and explains
results; code checks everything it produces. The 3D scenes and explainers only draw what the engine computed.

## How we used AI

**In the product**

- **"Why" questions answered with a film** (`backend/explain.py`): the AI chooses the explainer and scenes and words Dr. Toby's
  lines for the student's question; code enforces the rules and reports every change. When no film fits, it answers in plain
  words, and code removes any sentence with a number or a unit.
- **Built films** (`backend/builder.py`): the AI only chooses what the film shows when the question doesn't say (which of four
  experiments on other worlds, or which thing to change in a lab); code reads everything else, the engine computes, and the
  lines are templates. With the AI off, the builder uses a default.
- **Problem reader and tutor** (`backend/llm.py`, one module behind a provider switch): a free local model through
  [Ollama](https://ollama.com) (qwen2.5:3b) by default, or Claude through the Anthropic API, or AI off. It reads problems into
  structured values (each checked against the text by code), writes the tutor's explanations, and ranks candidate causes in the
  video lab's investigator. Code validates every answer.
- **Dr. Toby's voice:** Google's Gemini text-to-speech (free tier) when `GEMINI_API_KEY` is set (`backend/voice_gemini.py`).
  The free tier allows only a few voice requests a day, so a film's whole narration is voiced in one request, read with a
  pause between lines, and code finds the pauses and cuts it into one clip per line (each clip's length is checked against its
  words; a cut that doesn't fit is refused). Clips are kept, so a film plays with its voice for free from then on. Otherwise,
  or once the day's limit is reached, [Piper](https://github.com/rhasspy/piper), a free neural text-to-speech model that runs
  locally (voice `en_US-ryan-high`, `backend/tts.py`). One film never mixes the two voices. With neither, captions play
  without sound.
- **Dr. Toby himself:** a 2D vector drawing (SVG) of the team's character, drawn with Claude as the coding assistant
  (`frontend/src/toby/Toby2D.tsx`). He lip-syncs to his voice with six drawn mouth shapes, picked from the letter being spoken
  and opened by the voice's loudness, and is animated live: blinks, ear flicks, breathing, a waving tail, nods on stressed
  syllables and pencil gestures at the start of each phrase. An earlier 3D version (generated with Tripo, rigged in Blender)
  was retired because a sculpted model has no mouth to move.

**In development (disclosure, as the rules ask)**

- **Claude (Anthropic)** was used as an AI coding assistant throughout, in Claude Code and the Claude app. It wrote and refactored
  large parts of the code under the builder's direction: the 3D lab and explainer system (React Three Fiber scenes, camera
  shots, captions, live scenes driven by the engine), the physics-lab restyle, the Piper voice endpoint, Dr. Toby's 2D drawing,
  lip sync and animation, tests, and these docs. The builder set the goals and the physics rules above, chose the designs, and
  reviewed and tested the results in the running app.
- Physics models, equations and test cases were checked against hand calculations and known answers; no physics result
  comes from an AI.

## Run it

Backend (Python 3.11+):

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows; use `source .venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
uvicorn api:app --reload --reload-exclude .venv --reload-exclude uploads   # port 8000
```

The first start downloads Dr. Toby's voice (about 110 MB) into `backend/voices/`.

AI (free, local, optional): install [Ollama](https://ollama.com), then `ollama pull qwen2.5:3b`. Without it, the labs, explainers
and voice all work; typed questions need the AI.

Frontend (Node 20.19+):

```bash
cd frontend
npm install
npm run dev        # open http://localhost:5173 (proxies /api to the backend)
```

## The video lab: measure a real experiment

A student types a projectile problem, films the real experiment on a phone, and RealSim shows where theory and
reality agree, where they don't, and by how much, with honest uncertainties. Then an AI investigator, limited to
the measured evidence, suggests what might explain the gap and what to try next.

1. **Predict:** type a problem in plain English ("A marble rolls off an 80 cm table at 1.5 m/s…"). An LLM extracts
   the stated values; code converts units and draws the trajectory from the equations of motion.
2. **Record:** upload a phone video of the ball leaving the table. Mark the ball, the table edge and the floor (a
   magnifier helps), and say which ball it is: its known size gives the scale. A ruler in the shot is optional and
   makes the result tighter.
3. **Compare:** RealSim tracks the ball in every frame, converts pixels to metres, fits the flight and reports
   **g** and **v₀** with uncertainties. A table puts each prediction next to the measurement, with a verdict in σ,
   and automatic checks look at the camera's angle, a non-horizontal launch, poor tracking and too few frames. Repeat
   throws become trials and are combined.
4. **Investigate:** an AI suggests and ranks possible causes for each disagreement and proposes the next trial;
   follow-up questions are welcome.

**RealSim Buddy** explains by speaking and drawing. It shows its own animation of the student's throw, beside a live "What's
happening" description in words and equations with the measured numbers, or the same drawings on the real footage at one click.
"Walk me through it" freezes the ball mid-flight, puts its velocity and gravity arrows on it, adds the predicted path and points
to the biggest gap, speaking as it goes.
Students can ask their own questions out loud or by typing. It also points the way while marking, with a ring on the ball when it
can find one. The AI only chooses and orders fixed drawing actions, and every arrow is drawn by code from the measurement, so it
can't draw wrong physics. The walk-through itself needs no AI at all.

No video handy? **Try a sample video**: a synthetic throw whose true values are shown, so you can check that
RealSim's measurement contains them.

**No lab at all? Try a mystery experiment.** RealSim makes a clearly labelled simulated experiment that may hide one thing
the problem doesn't say: weaker gravity, a slower push, a taller table, a tilted edge, a rotated camera, a slow-motion file, or
nothing at all. Measure, compare and investigate, name the culprit, then reveal the answer, along with the row or check that
gave it away.

## Why the numbers can be trusted

- **Physics is code, never the LLM.** Trajectories, tracking (OpenCV colour tracking), calibration, fitting
  (`scipy.optimize.curve_fit`) and uncertainties are deterministic and unit-tested.
- **Prediction and measurement are independent.** They meet only in the comparison step. A prediction fed with
  measured values is labelled "uses measured inputs".
- **Uncertainty is computed, not assumed.** Each result carries an error budget, combined in quadrature: fit
  (covariance scaled by the real scatter), scale (a ruler's propagated click and length errors, or the ball's size), the camera's angle and the marked
  origin. Repeat trials are combined without hiding their spread; with one trial, RealSim says the spread is
  unknown.
- **Tested on real footage too.** Third-party lab videos (see `samples/internet/README.md`) drove the tracker's
  defences: only moving blobs count (fixed objects of the ball's colour are ignored), blobs must be about the
  size of the clicked ball, the ball is followed from the click so a second ball or a hand doesn't steal the
  track, reflections below the floor are ignored, white balls and right-to-left throws work, and the scale's own
  uncertainty is an input. On a real tennis-ball video with a stated scale of 2.7 ± 0.1 m, g = 9.57 ± 0.36 m/s².
- **Checked against someone else's analysis.** On a real horizontal launch filmed at 400 fps (credited in
  `samples/internet/README.md`), g = 9.71 ± 0.35 m/s², and the launch speed is within 2% of the clip author's own Tracker analysis.
- **A badly placed phone is handled, not ignored.** Perspective, then rotation, are found from the ball's own path
  and size, and undone with a virtual side-on view. A phone turned 15° with a ruler used to read g +16% off, at 16σ;
  now it is under 1% off. The uncertainty always includes how far the throw can vouch for the camera's angle.
- **Checked against known answers.** Synthetic videos of a ball on an exact parabola (with noise, motion blur and
  compression) go through the whole pipeline. g, v₀, launch height and landing point are recovered within the
  reported uncertainty, and over 300 noisy repeats the truth falls within 1σ about 68% of the time and within 2σ
  about 95%, so the error bars are neither too small nor padded. A deliberately wrong ruler length is caught.
- **The AI investigator can't invent causes.** It sees only the comparison: values, uncertainties, checks, known
  limitations, and candidate causes worked out by code. Code then checks its answer:
  - a cause that cites no real evidence is removed;
  - "likely" requires a differing comparison or a flagged check;
  - nothing is explained away when everything agrees;
  - numbers that don't appear in the evidence are flagged;
  - the summary of what was measured is written by code, so it can't contradict the table.
- **Buddy is held to the same rules.** Code removes any step that points at something not in the measurement or quotes a
  number that isn't in the evidence, declines questions that aren't about the experiment, adds a picture when an answer has
  none, and adds a hedged cause from RealSim's own list when a gap is shown without one. Each change is shown to the student.

## Project layout

```
backend/    Python 3.11+, FastAPI
  physics.py      theoretical model (pure functions)
  units.py        unit conversion; finds quantities in problem text
  tracking.py     HSV colour tracking, sub-pixel centroid per frame
  calibration.py  pixels -> metres from a ruler or the ball's size, with uncertainty
  camera.py       virtual side-on view of a badly placed phone
  analysis.py     flight segmentation, curve fitting, error budgets, trial combination
  comparison.py   prediction vs measurement, checks, candidate causes
  explain.py      "why" questions: a ready-made film cut for the question, or a plain answer
  builder.py      the film builder: new films for questions about other worlds
  director.py     the film director: any question, from Wikipedia to a 3D storyboard
  engines/        the specialised engines (optics, circuits, fields, pendulum, waves, orbits, gas, worlds …)
  buddy.py        spoken and drawn scripts: the walk-through, and the rules for AI-written ones
  llm.py          the only module that talks to an LLM: problem reader, investigator, Buddy
  synthetic.py    synthetic experiment videos with known motion
  videos.py       upload storage, sample videos, frames
  api.py          HTTP endpoints; also serves the built frontend
  tests/          pytest
frontend/   Vite + React + TypeScript; the trajectory is drawn as SVG from the backend's samples
```

## Setup details (AI providers)

**The film director's AI (free).** Put a Google AI Studio key in `backend/.env` as `GEMINI_API_KEY=...` (free tier, no
card; aistudio.google.com → Get API key). The director uses Gemini Flash-Lite first (answers in seconds), other Flash
models when one is busy, and the local model as a last resort. `GET /api/direct/status?probe=true` checks it. Optional:
`POLYPIZZA_KEY=...` (free account at poly.pizza) lets films show real low-poly models of the objects. Without Gemini, the
local model plans the films, slowly and more plainly.

**Dr. Toby's voice (free).** The same key gives him Gemini's voice (`Puck`; set `GEMINI_VOICE=` to use another Gemini voice).
The free tier allows about 10 voice requests a day per model, and resets at midnight Pacific time. A film made for a question
uses one request, then its clips are saved in `backend/cache/voice/`. A ready-made film that played in Piper's voice is voiced
by Gemini for next time once it has been watched to the end, while the day's spare requests last (`GEMINI_TTS_SPARE`,
default 4). `GEMINI_TTS=off` keeps Piper only; `GET /api/voice/status` shows the day's use without spending any. Questions are
remembered too (`backend/cache/asked/`): asking the same question again replays the same film, with its saved voice, at
once. Delete that folder to get fresh films.

Backend (Python 3.11+):

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows; use `source .venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
```

AI (free, runs locally): install [Ollama](https://ollama.com), then `ollama pull qwen2.5:3b` (about 2 GB, once).
Settings live in `backend/.env` (copy `.env.example`); the defaults need no file.

| `REALSIM_LLM_PROVIDER` | What it uses                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `ollama` (default)     | Local model, free. About 1 minute per investigation and 5–30 s per Buddy answer on a laptop CPU; fine for parsing, weaker at reasoning. |
| `anthropic`            | Claude via the API (`ANTHROPIC_API_KEY`, `REALSIM_MODEL`). Paid; the best explanations.                     |
| `none`                 | AI switched off: enter values by hand; RealSim's own candidate causes are shown.                            |

Frontend (Node 20.19+):

```bash
cd frontend
npm install
```

## Run details

- Backend: `cd backend && uvicorn api:app --reload --reload-exclude .venv --reload-exclude uploads` (port 8000)
- Frontend: `cd frontend && npm run dev`, then open http://localhost:5173 (it proxies `/api` to the backend)
- Tests: `cd backend && pytest -q` (about 7–10 minutes; includes synthetic-video round trips)
- Asking Buddy out loud uses the browser's speech recognition: Chrome and Edge have it (and may send the audio to their
  own speech service), and everywhere else the typing box is there instead. Spoken answers use the browser's built-in voice.
- Synthetic test video: `cd backend && python synthetic.py out.mp4 --noise 5 --blur 0.5` (writes `out.json` with
  the true positions)
- Problem-reader accuracy with the real model: `cd backend && python eval_parser.py`

## Deploy

One container serves both the app and the API:

```bash
docker build -t realsim .
docker run -p 8000:8000 realsim     # AI off by default; see the table above
```

- **Render** (free web service): New → Web Service → this repo → Docker. Render sets `PORT`; nothing else needed.
- **Hugging Face Spaces** (free CPU): create a Docker Space and add `app_port: 8000` to the Space's README header.
- **AI on a server:** set `REALSIM_LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` as secret environment variables
  (never commit them). Ollama needs a machine with enough RAM, so it suits local use.
- Uploaded videos are deleted after `REALSIM_UPLOAD_TTL_HOURS` (default 24). If the frontend is hosted on another
  origin, list it in `REALSIM_CORS_ORIGINS` (comma-separated).

Without Docker: `cd frontend && npm run build`, then `cd backend && uvicorn api:app --host 0.0.0.0`. The backend
serves `frontend/dist` automatically when it exists.

## Filming

**All you need:** prop your phone up side-on, keep the whole flight in view, and roll a ball off a table. Tell RealSim
which ball it is, and its known size becomes the scale. Any ball works: coloured and white balls are tracked by
colour or brightness, and others by their motion. A rotated phone is corrected, and a phone looking down or turned
is detected and rebuilt into a side-on view, with the uncertainty widened to match.

**For a tighter result:**
- put a ruler (ideally a metre stick) upright in the plane of the ball's path;
- film squarely from further back, using optical zoom rather than the ultra-wide lens;
- record several throws without moving the phone;
- use normal video at 60 fps. Slow-motion files may state the wrong frame rate, which makes g badly wrong; if you do use slow
  motion, enter the real rate under "Recorded in slow motion?".

Typical uncertainty in g: about 5–8% with the ball as the scale, about 3% with a ruler.
