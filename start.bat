@echo off
echo ============================================
echo   EVENTORA Full-Stack Server Launcher
echo ============================================
if not exist node_modules (
  echo Installing dependencies (first time only)...
  call npm install
)
echo Starting EVENTORA at http://localhost:5000 ...
start http://localhost:5000
node server.js
pause
