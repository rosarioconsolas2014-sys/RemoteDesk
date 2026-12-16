import { Download, Terminal, X } from 'lucide-react';

export function AgentDownloadModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Agente Nativo para Windows 10 / Windows 11
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            Los navegadores web aíslan el sistema operativo por seguridad y no permiten inyectar clics ni teclas globales sobre el escritorio de Windows. Para controlar una computadora remota de forma completa, ejecutá el agente nativo incluido en este paquete preconfigurado para tu servidor actual.
          </p>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-4 space-y-2">
            <div className="font-semibold text-slate-900 dark:text-slate-100">Qué incluye el paquete ZIP:</div>
            <ul className="list-disc pl-5 space-y-1">
              <li><code>agent.js</code> — Cliente WebSocket en Node.js puro con identificador persistente y transferencia de archivos real.</li>
              <li><code>win32-bridge.ps1</code> — Puente nativo Win32 (<code>user32.dll</code> / GDI+) para captura multi-monitor e inyección real de mouse y teclado.</li>
              <li><code>install-windows.bat</code> / <code>register-autostart.ps1</code> / <code>uninstall-windows.bat</code> — Instalador, servicio de inicio automático y desinstalador.</li>
              <li><code>electron-main.cjs</code> + <code>package.json</code> — Configuración lista de <code>electron-builder</code> para generar <code>RemoteDesk.exe</code> e instalador NSIS/Portable.</li>
              <li><code>config.json</code> — Preconfigurado automáticamente con la URL WebSocket de este servidor.</li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100">Pasos en la PC Windows destino:</div>
            <ol className="list-decimal pl-5 space-y-1">
              <li>Descargá y descomprimí <code>RemoteDesk-Windows-Agent.zip</code>.</li>
              <li>Ejecutá <code>install-windows.bat</code> (requiere Node.js 18+).</li>
              <li>Copiá el ID mostrado en consola y conectate desde la pestaña <strong>Inicio</strong>.</li>
            </ol>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
          >
            Cerrar
          </button>
          <a
            href="/api/agent/download"
            style={{ backgroundColor: 'var(--rd-accent)' }}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-2 hover:opacity-95"
          >
            <Download className="w-4 h-4" />
            Descargar RemoteDesk-Windows-Agent.zip
          </a>
        </div>
      </div>
    </div>
  );
}
