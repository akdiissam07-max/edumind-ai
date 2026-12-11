@echo off
powershell.exe -NoLogo -NoProfile -File "%~dp0configurer-compte.ps1"
set "SETUP_STATUS=%ERRORLEVEL%"
pause
exit /b %SETUP_STATUS%
