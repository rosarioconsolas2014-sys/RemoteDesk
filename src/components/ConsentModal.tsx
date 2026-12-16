import { useState } from 'react';
import { ShieldAlert, ShieldCheck, Monitor, MousePointer, Keyboard, FolderSync, Clipboard } from 'lucide-react';
import type { DevicePermissions, IncomingSessionRequest } from '../types';

interface ConsentModalProps {
  request: IncomingSessionRequest;
  onRespond: (
    sessionId: string,
    accept: boolean,
    grantedPermissions: DevicePermissions,
    rememberPeer: boolean,
    blockPeer: boolean
  ) => void;
}

export function ConsentModal({ request, onRespond }: ConsentModalProps) {
  const [perms, setPerms] = useState<DevicePermissions>(request.requestedPermissions);
  const [rememberPeer, setRememberPeer] = useState(false);

  const toggle = (key: keyof DevicePermissions) => {
    setPerms((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Solicitud de conexión entrante
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Autorización explícita requerida antes de iniciar el control remoto
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-900 dark:text-slate-100">{request.sourceName}</span>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{request.sourceId}</span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <span>{request.sourceOs || 'Sistema remoto'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{request.sourceIp || 'Red P2P'}</span>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2.5">
              Permisos concedidos para esta sesión:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { key: 'screen' as const, label: 'Ver pantalla', icon: Monitor },
                { key: 'mouse' as const, label: 'Controlar mouse', icon: MousePointer },
                { key: 'keyboard' as const, label: 'Controlar teclado', icon: Keyboard },
                { key: 'files' as const, label: 'Transferir archivos', icon: FolderSync },
                { key: 'clipboard' as const, label: 'Portapapeles compartido', icon: Clipboard },
              ].map((item) => {
                const Icon = item.icon;
                const active = perms[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggle(item.key)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5" />
                      {item.label}
                    </span>
                    <span>{active ? 'Sí' : 'No'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={rememberPeer}
              onChange={(e) => setRememberPeer(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700"
            />
            Agregar este equipo a mi lista de dispositivos autorizados
          </label>
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onRespond(request.sessionId, false, perms, false, true)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer whitespace-nowrap"
          >
            Rechazar y bloquear
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onRespond(request.sessionId, false, perms, false, false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Rechazar
            </button>
            <button
              type="button"
              onClick={() => onRespond(request.sessionId, true, perms, rememberPeer, false)}
              style={{ backgroundColor: 'var(--rd-accent)' }}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white hover:opacity-95 transition-opacity flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              Aceptar conexión
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
