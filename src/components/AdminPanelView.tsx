import { useCallback, useEffect, useState } from 'react';
import { Lock, ShieldCheck, PowerOff, RefreshCw, Server, Activity } from 'lucide-react';
import type { AuditLogRecord, DeviceRecord, IceConfigResponse } from '../types';

interface AdminOverview {
  devices: DeviceRecord[];
  activeSessions: Array<{
    id: string;
    sourceId: string;
    targetId: string;
    status: string;
    authMethod: string;
    startedAt: number;
  }>;
  auditLogs: AuditLogRecord[];
  iceConfig: IceConfigResponse;
  services: {
    signalingWs: string;
    sqliteDb: string;
    onlineCount: number;
    activeSessionCount: number;
    uptimeSec: number;
  };
}

export function AdminPanelView({
  adminToken,
  onSetAdminToken,
}: {
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
}) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);

  const checkStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      });
      const data = await res.json();
      setConfigured(Boolean(data.configured));
      if (!data.authenticated && adminToken) {
        onSetAdminToken(null);
      }
    } catch {
      setConfigured(true);
    }
  }, [adminToken, onSetAdminToken]);

  const loadOverview = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        setOverview(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [adminToken, onSetAdminToken]);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    if (adminToken) {
      loadOverview();
    }
  }, [adminToken, loadOverview]);

  const handleClaimOrLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const endpoint = configured ? '/api/admin/login' : '/api/admin/claim';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Acceso denegado');
        return;
      }
      setPasscode('');
      onSetAdminToken(data.token);
    } catch {
      setAuthError('Error de conexión con el servidor.');
    }
  };

  const terminateSession = async (sessionId: string) => {
    await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/terminate`, { method: 'POST' });
    loadOverview();
  };

  if (!adminToken) {
    return (
      <div className="max-w-md mx-auto py-12">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {configured === false ? 'Configurar contraseña de administración' : 'Panel de Administración Central'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {configured === false
                  ? 'Primer inicio: definí la contraseña maestra para proteger el panel administrativo.'
                  : 'Ingresá la contraseña administrativa verificada por el servidor.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleClaimOrLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {configured === false ? 'Nueva contraseña de administrador (mín. 6 caracteres)' : 'Contraseña de administrador'}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {authError && <p className="text-xs text-red-500">{authError}</p>}
            <button
              type="submit"
              style={{ backgroundColor: 'var(--rd-accent)' }}
              className="w-full py-2.5 rounded-lg text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
            >
              {configured === false ? 'Guardar e ingresar' : 'Desbloquear panel'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Panel de Administración Central
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Control centralizado de servicios, sesiones activas, dispositivos y seguridad.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          <button
            type="button"
            onClick={() => onSetAdminToken(null)}
            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            Cerrar sesión admin
          </button>
        </div>
      </div>

      {overview && (
        <>
          {/* Real Service Health */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Señalización WebSocket</span>
                <Activity className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-2">
                Operativo · {overview.services.onlineCount} en línea
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Base de datos SQLite</span>
                <Server className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-2">
                Operativa · {overview.devices.length} equipos
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Sesiones activas</span>
                <ShieldCheck className="w-4 h-4 text-blue-500" />
              </div>
              <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-2 tabular-nums">
                {overview.services.activeSessionCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">STUN / TURN</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-2">
                {overview.iceConfig.stunServers.length} STUN · {overview.iceConfig.turnUrl ? 'TURN activo' : 'Solo STUN'}
              </div>
              <div className="font-mono text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Uptime servidor: {overview.services.uptimeSec}s
              </div>
            </div>
          </div>

          {/* Active Sessions Live Kill Switch */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sesiones activas en curso
            </h2>
            {overview.activeSessions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                No hay sesiones remotas activas en este momento.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {overview.activeSessions.map((ses) => (
                  <div key={ses.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {ses.sourceId} → {ses.targetId}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 ml-3">
                        {ses.id} · Auth: {ses.authMethod} · Inicio: {new Date(ses.startedAt).toLocaleTimeString('es-AR')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => terminateSession(ses.id)}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <PowerOff className="w-3.5 h-3.5" />
                      Cerrar sesión inmediatamente
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Registered Devices Security Summary */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Dispositivos registrados y políticas de permisos
              </h2>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">ID</th>
                  <th className="py-3 px-4 font-medium">Nombre / Grupo</th>
                  <th className="py-3 px-4 font-medium">Tipo</th>
                  <th className="py-3 px-4 font-medium">Acceso desatendido</th>
                  <th className="py-3 px-4 font-medium">Autorizados / Bloqueados</th>
                  <th className="py-3 px-4 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {overview.devices.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4 font-mono tabular-nums">{d.id}</td>
                    <td className="py-3 px-4">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{d.name}</span>
                      <span className="text-slate-400 ml-2">· {d.group_name}</span>
                    </td>
                    <td className="py-3 px-4">{d.agent_type}</td>
                    <td className="py-3 px-4">{d.has_unattended_password ? 'Configurado (scrypt)' : 'No'}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {d.authorized_peers.length} / {d.blocked_peers.length}
                    </td>
                    <td className="py-3 px-4">
                      <span className={d.online ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400'}>
                        {d.online ? 'En línea' : 'Desconectado'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
