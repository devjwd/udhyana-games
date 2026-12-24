@echo off
title Udhyana Games - Update Reception App
color 0A
cls

echo =================================================================
echo             UDHYANA GAMES - RECEPTION APP UPDATER
echo =================================================================
echo.
where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo [ERROR] Node.js is not available on PATH.
    pause
    exit /b 1
)

where npm >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo [ERROR] npm is not available on PATH.
    pause
    exit /b 1
)

cd /d "%~dp0..\"

echo [1/3] Syncing latest offline stations, games, and pricing...
node scripts/sync-offline-data.mjs
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo [ERROR] Synchronization failed!
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [2/3] Building the portable Windows reception folder...
call npm run package:folder
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo [ERROR] Build failed!
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [3/3] Preparing the copyable reception folder...
node scripts/post-build-copy.mjs
if %ERRORLEVEL% NEQ 0 (
    color 0C
    echo [ERROR] Failed to prepare the reception folder!
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo =================================================================
echo [SUCCESS] Build complete.
echo Copy the entire "Udhyana Reception Folder" to the reception PC.
echo Run "Udhyana Games Reception.exe" from inside that folder.
echo Reception data and configuration are stored in its "ReceptionData" folder.
echo =================================================================
echo.
pause
