@echo off
cd /d "%~dp0"
node scripts\dev-host.mjs
if /i not "%~1"=="--no-pause" pause
