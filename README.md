# RealSim

Where textbook physics meets the real world. See [CLAUDE.md](CLAUDE.md) for the project brief.

## Setup

Backend (Python 3.11+):

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows; use `source .venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
cp ../.env.example .env       # then add your ANTHROPIC_API_KEY
```

Frontend (Node 20+):

```bash
cd frontend
npm install
```

## Run

- Backend: `cd backend && uvicorn api:app --reload` (http://localhost:8000)
- Frontend: `cd frontend && npm run dev` (http://localhost:5173, proxies `/api` to the backend)
- Tests: `cd backend && pytest -q`

Without an API key the problem reader is disabled, but parameters can still be entered by hand.
