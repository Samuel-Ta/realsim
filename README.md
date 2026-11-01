# RealSim

Where textbook physics meets the real world. See [CLAUDE.md](CLAUDE.md) for the project brief.

## Setup

Backend (Python 3.11+):

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows; use `source .venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
```

Problem reader (free, runs locally): install [Ollama](https://ollama.com), then

```bash
ollama pull qwen2.5:3b        # ~2 GB, one time
```

Settings live in `backend/.env` (copy `../.env.example`); the defaults need no file.
To use Claude instead, set `REALSIM_LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`.

Frontend (Node 20+):

```bash
cd frontend
npm install
```

## Run

- Backend: `cd backend && uvicorn api:app --reload --reload-exclude .venv --reload-exclude uploads` (http://localhost:8000)
- Frontend: `cd frontend && npm run dev` (http://localhost:5173, proxies `/api` to the backend)
- Tests: `cd backend && pytest -q` (about a minute; includes synthetic-video round trips)
- Synthetic test video: `cd backend && python synthetic.py out.mp4 --noise 5 --blur 0.5` (writes `out.json` with the true positions)
- Problem reader accuracy (uses the real model, ~1 min): `cd backend && python eval_parser.py`

If the problem reader is unavailable, parameters can still be entered by hand.
