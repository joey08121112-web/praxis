@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Please install Node.js 24 and reopen TEAM-START.cmd & pause & exit /b 1)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" || (echo Node.js 24 required & pause & exit /b 1)
node --no-warnings team.js
if errorlevel 1 pause