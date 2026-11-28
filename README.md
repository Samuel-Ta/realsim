# RealSim

**Ask why. See it happen.** STEM2Connect AI Hackathon 2026, Education track.

A student asks a physics question in their own words. Dr. Toby, RealSim's tutor, answers with a short narrated 3D film,
then opens the experiment as a live lab they can change. Every number comes from RealSim's physics engine, never the AI.

## What it does

- **Answers any why or how question with a film.** A ready-made film cut for the question (12 films), a new film built from
  a physics template ("How high could I jump on the Moon?", "What if the string were longer?"), or a film made from scratch
  from a Wikipedia article ("How does a microwave heat food?").
- **13 live labs.** Pendulum, lenses, fields, waves, orbits, gas, projectiles, circuits, pulleys and more. Move a slider and
  the engine recomputes everything.
- **Solves homework.** Type a problem; the AI reads the values, code checks each one against the text, the engine solves it
  and builds it in 3D with a step-by-step lesson.
- **Measures real experiments.** Film a ball rolling off a table; RealSim tracks it and measures g with honest error bars.

## The rule

Physics is code, never the AI. The AI picks films, writes lines and plans shots; code checks everything it returns (a line
with a number in it is replaced, a value not in the problem is dropped).

## Run it (Windows)

1. Install Python 3.11+, Node 20+ and (optional) [Ollama](https://ollama.com), then `ollama pull qwen2.5:3b`.
2. `cd backend`, `python -m venv .venv`, `.venv\Scripts\activate`, `pip install -r requirements.txt`
3. `cd frontend`, `npm install`
4. Double-click `start-realsim.bat` and open http://localhost:5173.

Optional, both free: copy `.env.example` to `backend/.env` and add a `GEMINI_API_KEY` (Google AI Studio) for film planning
and Dr. Toby's Gemini voice, and a `POLYPIZZA_KEY` for 3D models in directed films. Without them, the local model and the
Piper voice are used. Tests: `cd backend && pytest -q`.

## How it's built

FastAPI, NumPy and SciPy (physics engine, tracking); React, three.js and React Three Fiber (films and labs); Gemini free tier
(film director, voice), Ollama qwen2.5:3b (problem reader, tutor), Piper (offline voice), Wikipedia API (facts).

## AI disclosure

Claude (Anthropic) was used as a coding assistant throughout, in Claude Code and the Claude app. It wrote large parts of the
code under the builder's direction; the builder set the goals and physics rules, chose the designs, and tested the results.
Physics results were checked against hand calculations and known answers.

## Credits

Planetary data: NASA planetary fact sheets. Planet maps: Solar System Scope (CC BY 4.0). Desk texture: Poly Haven (CC0).
Directed films: facts from Wikipedia (CC BY-SA) and 3D models from Poly Pizza, credited in each film. Real lab videos used for testing: see `samples/internet/README.md`.
