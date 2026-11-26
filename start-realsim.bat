@echo off
rem Starts RealSim: the backend (port 8000), the frontend (port 5173) and, if installed, Ollama for the AI.
rem Each opens in its own window; close a window to stop that part.
cd /d "%~dp0"
echo Starting RealSim...
start "RealSim backend" cmd /k "cd /d "%~dp0backend" && call .venv\Scripts\activate && uvicorn api:app --reload --reload-exclude .venv --reload-exclude uploads"
start "RealSim frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"
where ollama >/dev/null 2>/dev/null && (tasklist | find /i "ollama" >/dev/null || start "Ollama" cmd /k ollama serve)
echo RealSim is starting. Open http://localhost:5173 in a few seconds.
timeout /t 6 >nul
