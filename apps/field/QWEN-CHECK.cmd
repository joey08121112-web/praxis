@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
echo Up to 3 billable Qwen Plus requests using synthetic rules only.
choice /C YN /M "Send to DashScope Beijing"
if not "%errorlevel%"=="1" exit /b 1
"%ProgramFiles%\nodejs\node.exe" ops\qwen.cjs --live
pause
