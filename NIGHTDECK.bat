@echo off
REM NIGHTDECK - one launcher for everything (chat AI, ComfyUI, web app)
if not "%~1"=="min" ( start "NIGHTDECK" /MIN "%~f0" min & exit /b )
title NIGHTDECK - close this window to shut everything down
cd /d "E:\OII\nighthub"

echo Closing old instances...
taskkill /IM "Comfy Desktop.exe" /T /F >nul 2>&1
for %%P in (7860 5001 5002 8188 8001) do (
  for /f "tokens=5" %%I in ('netstat -ano -p tcp ^| findstr /R /C:"127.0.0.1:%%P .*LISTENING" /C:"0.0.0.0:%%P .*LISTENING"') do taskkill /PID %%I /T /F >nul 2>&1
)
timeout /t 2 >nul

echo Starting NIGHTDECK...
node server.js
if %errorlevel%==0 exit
echo.
echo NIGHTDECK stopped with an error (see above). This window closes in 30 seconds.
timeout /t 30
exit
