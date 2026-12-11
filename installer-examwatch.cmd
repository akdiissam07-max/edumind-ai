@echo off
powershell.exe -NoLogo -NoProfile -File "%~dp0install-windows.ps1" -Guided
set "SETUP_STATUS=%ERRORLEVEL%"
pause
exit /b %SETUP_STATUS%
