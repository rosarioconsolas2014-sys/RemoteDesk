# RemoteDesk — Agente Nativo para Windows 10 / Windows 11

Este paquete contiene el agente nativo de **RemoteDesk** para Windows, encargado de:
- Registrar el equipo con su identificador único persistente (`device.json`).
- Capturar la pantalla real del escritorio y múltiples monitores mediante Win32 / GDI+.
- Inyectar eventos autorizados de mouse y teclado (`user32.dll` / `SendInput`) únicamente tras la aprobación explícita o contraseña desatendida configurada.
- Exponer el explorador de archivos local, transferencia reanudable por bloques y diagnóstico del sistema.

## Ejecución rápida (Portable)
1. Descomprimí el archivo `RemoteDesk-Windows-Agent.zip`.
2. Ejecutá `install-windows.bat` (instala `ws` y abre la conexión con tu servidor RemoteDesk).
3. En pantalla verás el ID único de este equipo para conectarte desde la interfaz web.

## Compilar `RemoteDesk.exe` e Instalador NSIS
```bash
npm install
npm run build:win
```
Esto genera en `dist/`:
- Instalador completo (`RemoteDesk Setup 1.0.0.exe`)
- Versión portable (`RemoteDesk 1.0.0.exe`)

## Desinstalación completa
Ejecutá `uninstall-windows.bat` para quitar el servicio de inicio automático y eliminar las credenciales locales.
