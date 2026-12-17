@echo off
cd /d "%~dp0"
node scripts\dev-stop.mjs
if /i not "%~1"=="--no-pause" pause
