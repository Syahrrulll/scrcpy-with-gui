@echo off
title ScrcpyHub - ADB Manager
color 0B
echo.
echo  ========================================
echo   ^⚡ ScrcpyHub v2.0 - ADB ^& Scrcpy Manager
echo  ========================================
echo.
echo  Starting server...
cd /d "%~dp0hub"
if not exist node_modules call npm install --omit=dev
start "" "http://localhost:3007"
node server.js
pause
