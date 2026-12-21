@echo off
title ScrcpyHub Virtual Camera — Driver Installer
color 0F

:: Self-elevate to Administrator if not already elevated
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Meminta izin Administrator (UAC)...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo.
echo  =======================================================
echo   ScrcpyHub Virtual Camera — Standalone Driver Installer
echo  =======================================================
echo.

set "VCAM_DIR=%~dp0bin\vcam"
set "DLL64=%VCAM_DIR%\obs-virtualcam-module64.dll"
set "DLL32=%VCAM_DIR%\obs-virtualcam-module32.dll"

if not exist "%DLL64%" (
    echo [ERROR] File tidak ditemukan: %DLL64%
    pause
    exit /b 1
)

echo [1/3] Mendaftarkan driver 64-bit...
regsvr32.exe /s "%DLL64%"

if exist "%DLL32%" (
    echo [2/3] Mendaftarkan driver 32-bit...
    if exist "C:\Windows\SysWOW64\regsvr32.exe" (
        "C:\Windows\SysWOW64\regsvr32.exe" /s "%DLL32%"
    ) else (
        regsvr32.exe /s "%DLL32%"
    )
)

echo [3/3] Mengatur nama kamera menjadi "ScrcpyHub Virtual Camera"...
reg add "HKLM\SOFTWARE\Classes\CLSID\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /ve /t REG_SZ /d "ScrcpyHub Virtual Camera" /f >nul
reg add "HKLM\SOFTWARE\Classes\CLSID\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\Instance\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /t REG_SZ /d "ScrcpyHub Virtual Camera" /f >nul
reg add "HKLM\SOFTWARE\Classes\Wow6432Node\CLSID\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /ve /t REG_SZ /d "ScrcpyHub Virtual Camera" /f >nul
reg add "HKLM\SOFTWARE\Classes\Wow6432Node\CLSID\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\Instance\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /t REG_SZ /d "ScrcpyHub Virtual Camera" /f >nul

echo.
reg query "HKCR\CLSID\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" >nul 2>&1
if %errorlevel% equ 0 (
    color 0A
    echo  [SUKSES] "ScrcpyHub Virtual Camera" berhasil terdaftar di Windows!
    echo  Kamu sekarang bisa langsung memilihnya di Zoom, Discord, Meet, atau Chrome.
    echo  Refresh halaman http://localhost:3000 pada tab HP Webcam untuk melihat status aktif.
) else (
    color 0C
    echo  [GAGAL] Driver belum masuk ke registry. Coba klik kanan file ini -^> Run as administrator.
)
echo.
pause
