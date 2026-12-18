@echo off
cd /d "%~dp0"
node qa.js
if errorlevel 1 echo Local test failed. Check RC6-report.json and console.
pause
