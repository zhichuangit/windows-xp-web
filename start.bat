@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%PORT%"=="" set PORT=5180
node tools\build-static.js
start "" "http://localhost:%PORT%"
node tools\serve-static.js
pause