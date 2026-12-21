@echo off
title ScrcpyHub - ADB Manager
color 0B
echo.
echo  ========================================
echo   ^⚡ ScrcpyHub v2.0 - ADB ^& Scrcpy Manager
echo  ========================================
echo.
echo  Checking port 3007...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3007 " ^| findstr "LISTENING"') do (
    echo  Stopping previous ScrcpyHub on PID %%a...
    rem only a node.exe (an old ScrcpyHub), never another program on this port
    taskkill /PID %%a /F /FI "IMAGENAME eq node.exe" >nul 2>&1
)
echo  Starting server...
cd /d "%~dp0hub"
if not exist node_modules call npm install --omit=dev
start "" "http://localhost:3007"
node server.js
pause
