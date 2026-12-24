@echo off
setlocal enabledelayedexpansion
title Udhyana Games - Server & USB Package Creator
color 0A

:: Check for Administrator privileges
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [Requesting Administrator Elevation...]
    powershell -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

cls
echo ================================================================
echo       UDHYANA GAMES -- MAIN SERVER & POD USB PREPARATION
echo ================================================================
echo.

where node >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] Node.js is not available on PATH.
    echo Install Node.js 20 LTS, reopen the terminal, and run this launcher again.
    pause
    exit /b 1
)

where npm >nul 2>&1
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] npm is not available on PATH.
    pause
    exit /b 1
)

if not exist "%~dp0..\package.json" (
    echo [ERROR] package.json not found in the project root.
    pause
    exit /b 1
)

:: 1. Open Windows Firewall Port 3000 so Pods can connect
echo [1/4] Ensuring Windows Firewall allows Pod connections on Port 3000...
netsh advfirewall firewall show rule name="Udhyana Lounge Port 3000" >nul 2>&1
if %errorlevel% neq 0 (
    netsh advfirewall firewall add rule name="Udhyana Lounge Port 3000" dir=in action=allow protocol=TCP localport=3000 profile=any >nul
    echo       - Firewall rule created successfully for Port 3000!
) else (
    echo       - Firewall rule already active.
)
echo.

:: 2. Auto-Detect a reachable LAN IPv4 Address
echo [2/4] Detecting your Local Wi-Fi / LAN IP Address...
for /f "usebackq delims=" %%a in (`powershell -NoProfile -Command "$ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' -and $_.PrefixOrigin -ne 'WellKnown' } | Sort-Object InterfaceMetric,IPAddress | Select-Object -First 1; if ($ip) { $ip.IPAddress }"`) do set SERVER_IP=%%a

if "!SERVER_IP!"=="" (
    color 0C
    echo [ERROR] No LAN IPv4 address was detected.
    echo Connect the reception PC to the lounge network and run this launcher again.
    pause
    exit /b 1
)

echo       - Detected Main Server IP: %SERVER_IP%
echo.

:: 3. Create and Sync the Dedicated Pod Folder
echo [3/4] Preparing Dedicated Pod Folder: UDHYANA_STATION_POD...
set POD_DIR=%~dp0..\UDHYANA_STATION_POD
if not exist "%POD_DIR%" mkdir "%POD_DIR%"

:: Save server IP into config file so pod script can read it with ZERO typing
echo %SERVER_IP%> "%POD_DIR%\server_ip.txt"

echo       - Folder ready at: %POD_DIR%
echo       - Server IP configured: %SERVER_IP%
echo.

:: 4. Check for USB Drives to auto-copy
echo [4/4] Checking for USB Flash Drive...
set USB_FOUND=0
for /f "tokens=1" %%d in ('powershell -NoProfile -Command "Get-Volume | Where-Object { $_.DriveType -eq 'Removable' -and $_.DriveLetter } | Select-Object -ExpandProperty DriveLetter"') do (
    if exist "%%d:\" (
        set USB_FOUND=1
        echo       - Removable USB Drive found at %%d:\
        echo       - Copying UDHYANA_STATION_POD folder to USB...
        xcopy "%POD_DIR%" "%%d:\UDHYANA_STATION_POD\" /E /I /Y >nul
        echo       - Done! Entire 'UDHYANA_STATION_POD' folder copied to USB (%%d:\)
    )
)

if %USB_FOUND%==0 (
    echo       - No USB drive currently inserted.
    echo       - You can copy the 'UDHYANA_STATION_POD' folder directly to any USB drive!
)

echo.
echo ================================================================
echo                  POD PACKAGE READY TO GO!
echo ================================================================
echo.
echo  1. Copy the 'UDHYANA_STATION_POD' folder to your USB drive.
echo  2. Plug that USB drive into each NEC VersaPro pod and double-click:
echo     1_SETUP_THIS_POD.bat
echo.
echo ================================================================
echo.
echo Starting Udhyana Games Server on http://%SERVER_IP%:3000 ...
echo.
pause
cd /d "%~dp0..\"
set HOST=0.0.0.0
npm run dev
