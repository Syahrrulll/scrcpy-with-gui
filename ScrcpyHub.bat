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
start "" "http://localhost:3006"
node server.js
pause
