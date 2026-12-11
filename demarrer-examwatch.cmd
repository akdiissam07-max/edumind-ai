@echo off
setlocal
if not exist "%~dp0install-config.json" (
    echo Installez EduMind AI avant le premier lancement.
    echo Suivez docs\manuel-utilisateur.md dans le dossier de l'application.
    pause
    exit /b 1
)

echo Une fois le serveur demarre, ouvrez http://127.0.0.1:3100 dans votre navigateur.
echo Appuyez sur Ctrl+C dans cette fenetre pour arreter EduMind AI.
powershell.exe -NoProfile -File "%~dp0start.ps1"
set "APP_EXIT=%ERRORLEVEL%"
if not "%APP_EXIT%"=="0" (
    echo Le serveur s'est arrete avec le code %APP_EXIT%.
    echo Si PowerShell bloque le script, demandez au responsable Windows de verifier la distribution.
    pause
)
exit /b %APP_EXIT%
