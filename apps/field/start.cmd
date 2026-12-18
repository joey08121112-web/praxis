@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js 24 required & pause & exit /b 1)
start "" /b cmd /c "timeout /t 2 >nul & start http://127.0.0.1:18756"
node server.js
pause
