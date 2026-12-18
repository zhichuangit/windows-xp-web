@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%PORT%"=="" set PORT=5180
start "" "http://localhost:%PORT%"
node server\index.js
pause
