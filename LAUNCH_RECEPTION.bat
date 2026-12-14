@echo off
title Udhyana Reception Desk
color 0A
setlocal
set "ELECTRON_RUN_AS_NODE="

if not exist "%~dp0node_modules\electron\dist\electron.exe" (
    color 0C
    echo [ERROR] Electron runtime is missing.
    echo Run npm install first, or use Udhyana Reception.exe.
    pause
    exit /b 1
)

if not exist "%~dp0electron\main.js" (
    color 0C
    echo [ERROR] Electron application files are missing.
    pause
    exit /b 1
)

start "" /D "%~dp0" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."

