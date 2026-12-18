@echo off
setlocal
cd /d "%~dp0" || exit /b 1
"%ProgramFiles%\nodejs\node.exe" ops\test.cjs
pause
