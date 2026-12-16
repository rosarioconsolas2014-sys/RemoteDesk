@echo off
title Instalador de RemoteDesk Agent (Windows 10/11)
echo ====================================================
echo   RemoteDesk - Instalacion del Agente Nativo Windows
echo ====================================================
echo.
where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
  echo [ERROR] Node.js 18+ es requerido para ejecutar el agente en modo fuente.
  echo Instala Node.js desde https://nodejs.org o compila RemoteDesk.exe con npm run build:win
  pause
  exit /b 1
)
echo Instalando dependencias del agente...
call npm install --omit=dev
echo.
set /p AUTOSTART="Deseas habilitar el inicio automatico con Windows? (S/N): "
if /I "%AUTOSTART%"=="S" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0register-autostart.ps1" -Enable
)
echo.
echo Iniciando RemoteDesk Agent...
node "%~dp0agent.js"
pause
