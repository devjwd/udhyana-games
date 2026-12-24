@echo off
powershell.exe -NoProfile -Command "$link=Join-Path ([Environment]::GetFolderPath('Startup')) 'Udhyana Station Pod.lnk'; if(Test-Path -LiteralPath $link){Remove-Item -LiteralPath $link}"
if errorlevel 1 pause
