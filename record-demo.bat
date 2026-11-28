@echo off
rem Records the demo video: opens RealSim in its own Edge window, which plays the demo script and records itself.
rem Start the app first (start-realsim.bat). The video is saved to your Downloads folder as realsim-demo.webm.
start "" msedge --user-data-dir="%TEMP%\realsim-demo-edge" --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required --auto-accept-this-tab-capture --force-device-scale-factor=1 --window-position=0,0 --window-size=1920,1112 --app="http://localhost:5173/?demo=record"
