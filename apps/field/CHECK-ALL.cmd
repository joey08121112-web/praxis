@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
echo Local QA, Rust build and read-only ME probes. No signing.
choice /C NY /M "Also send up to three billable synthetic Qwen requests"
if errorlevel 3 exit /b 1
if errorlevel 2 (node check-all.cjs --qwen) else (node check-all.cjs)
set "status=%errorlevel%"
pause
exit /b %status%
