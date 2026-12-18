@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "DASHSCOPE_API_KEY="
"%ProgramFiles%\nodejs\node.exe" live\operator.cjs
pause
