@echo off
title ScrcpyHub - ADB Manager
color 0B
echo.
echo  ========================================
echo   ^⚡ ScrcpyHub v2.0 - ADB ^& Scrcpy Manager
echo  ========================================
echo.
echo  Checking port 3000...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    echo  Stopping previous server on PID %%a...
    taskkill /PID %%a /F >nul 2>&1
)
echo  Starting server...
cd /d "%~dp0hub"
start "" "http://localhost:3000"
node server.js
pause
