@echo off
set "POD_FOLDER=%~dp0"
powershell.exe -NoProfile -Command "$w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Udhyana Station Pod.lnk')); $s.TargetPath=Join-Path $env:POD_FOLDER 'Start Pod.exe'; $s.WorkingDirectory=$env:POD_FOLDER; $s.Save()"
if errorlevel 1 pause
