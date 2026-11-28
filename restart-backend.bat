@echo off
rem Restart RealSim's backend: use it if a code change didn't reload by itself.
rem Stops whatever is serving port 8000, then starts the backend again in its own window.
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":8000 .*LISTENING"') do taskkill /F /T /PID %%p >nul 2>nul
timeout /t 2 /nobreak >nul
start "RealSim backend" cmd /k "cd /d "%~dp0backend" && call .venv\Scripts\activate && uvicorn api:app --reload --reload-exclude .venv --reload-exclude uploads"
