@echo off
title Udhyana Reception Desk
color 0A
setlocal
set "ELECTRON_RUN_AS_NODE="

if not exist "%~dp0..\node_modules\electron\dist\electron.exe" (
    color 0C
    echo [ERROR] Electron runtime is missing.
    echo Run npm install first, or run Start Reception.cmd in Udhyana Reception Folder.
    pause
    exit /b 1
)

if not exist "%~dp0..\electron\main.js" (
    color 0C
    echo [ERROR] Electron application files are missing.
    pause
    exit /b 1
)

start "" /D "%~dp0.." "%~dp0..\node_modules\electron\dist\electron.exe" "%~dp0.."

