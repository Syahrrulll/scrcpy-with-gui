@echo off
title ScrcpyHub - ADB Manager
color 0B
echo.
echo  ========================================
echo   ^⚡ ScrcpyHub v2.0 - ADB ^& Scrcpy Manager
echo  ========================================
echo.
rem another port: set SCRCPYHUB_PORT=3007 before running this
if not defined SCRCPYHUB_PORT set SCRCPYHUB_PORT=3000
echo  Checking port %SCRCPYHUB_PORT%...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%SCRCPYHUB_PORT% " ^| findstr "LISTENING"') do (
    echo  Stopping previous ScrcpyHub on PID %%a...
    rem only a node.exe (an old ScrcpyHub), never another program on this port
    taskkill /PID %%a /F /FI "IMAGENAME eq node.exe" >nul 2>&1
)
echo  Starting server...
cd /d "%~dp0hub"
if not exist node_modules call npm install --omit=dev
start "" "http://localhost:%SCRCPYHUB_PORT%"
node server.js
pause
