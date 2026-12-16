@echo off
title Desinstalador de RemoteDesk Agent
echo Eliminando tarea de inicio automatico de RemoteDesk...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0register-autostart.ps1" -Disable
echo Limpiando configuracion local...
if exist "%~dp0device.json" del /f /q "%~dp0device.json"
echo Desinstalacion completada. Podes borrar esta carpeta de forma segura.
pause
