import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { AuditLogRecord, FileTransferHistoryRecord, SessionRecord } from '../types';

interface HistoryAuditViewProps {
  sessions: SessionRecord[];
  transfers: FileTransferHistoryRecord[];
  auditLogs: AuditLogRecord[];
  onRefresh: () => void;
}

function formatDuration(sec: number): string {
  if (!sec) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

export function HistoryAuditView({
  sessions,
  transfers,
  auditLogs,
  onRefresh,
}: HistoryAuditViewProps) {
  const [tab, setTab] = useState<'sessions' | 'transfers' | 'audit'>('sessions');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${s.id} ${s.source_device_id} ${s.target_device_id} ${s.initiator_user} ${s.connection_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, statusFilter, search]);

  const filteredTransfers = useMemo(() => {
    if (!search.trim()) return transfers;
    const q = search.toLowerCase();
    return transfers.filter((t) =>
      `${t.filename} ${t.source_device_id} ${t.target_device_id} ${t.status}`.toLowerCase().includes(q)
    );
  }, [transfers, search]);

  const filteredAudit = useMemo(() => {
    if (!search.trim()) return auditLogs;
    const q = search.toLowerCase();
    return auditLogs.filter((a) =>
      `${a.event_type} ${a.device_id} ${a.actor_device_id} ${a.details}`.toLowerCase().includes(q)
    );
  }, [auditLogs, search]);

  const exportCsv = () => {
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];
    if (tab === 'sessions') {
      headers = ['ID', 'Fecha', 'Origen', 'Destino', 'Usuario', 'Tipo', 'Autenticacion', 'Duracion(s)', 'Archivos', 'Estado'];
      rows = filteredSessions.map((s) => [
        s.id,
        new Date(s.started_at).toISOString(),
        s.source_device_id,
        s.target_device_id,
        s.initiator_user,
        s.connection_type,
        s.auth_method,
        s.duration_sec,
        s.files_transferred,
        s.status,
      ]);
    } else if (tab === 'transfers') {
      headers = ['ID', 'Fecha', 'Archivo', 'Tamano(B)', 'Direccion', 'Origen', 'Destino', 'Estado'];
      rows = filteredTransfers.map((t) => [
        t.id,
        new Date(t.created_at).toISOString(),
        t.filename,
        t.size_bytes,
        t.direction,
        t.source_device_id,
        t.target_device_id,
        t.status,
      ]);
    } else {
      headers = ['ID', 'Fecha', 'Evento', 'Severidad', 'Equipo', 'Actor', 'Detalle'];
      rows = filteredAudit.map((a) => [
        a.id,
        new Date(a.timestamp).toISOString(),
        a.event_type,
        a.severity,
        a.device_id,
        a.actor_device_id,
        a.details,
      ]);
    }

    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `remotedesk-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Historial y auditoría
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Registro persistente en SQLite de sesiones remotas, transferencias de archivos y eventos de autorización.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Actualizar
          </button>
          <button
            type="button"
            onClick={exportCsv}
            style={{ backgroundColor: 'var(--rd-accent)' }}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white hover:opacity-95 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {[
            { id: 'sessions' as const, label: `Sesiones (${sessions.length})` },
            { id: 'transfers' as const, label: `Transferencias (${transfers.length})` },
            { id: 'audit' as const, label: `Auditoría (${auditLogs.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          {tab === 'sessions' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="all">Todos los estados</option>
              <option value="active">Activas</option>
              <option value="completed">Completadas</option>
              <option value="rejected">Rechazadas</option>
              <option value="blocked">Bloqueadas</option>
              <option value="interrupted">Interrumpidas</option>
            </select>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar registros..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {tab === 'sessions' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Fecha y hora</th>
                <th className="py-3 px-4 font-medium">Origen</th>
                <th className="py-3 px-4 font-medium">Destino</th>
                <th className="py-3 px-4 font-medium">Usuario</th>
                <th className="py-3 px-4 font-medium">Conexión / Auth</th>
                <th className="py-3 px-4 font-medium">Duración</th>
                <th className="py-3 px-4 font-medium">Transferencias</th>
                <th className="py-3 px-4 font-medium">Resultado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredSessions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Sin registros de sesiones para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredSessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {new Date(s.started_at).toLocaleString('es-AR')}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{s.source_device_id}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{s.target_device_id}</td>
                    <td className="py-3 px-4">{s.initiator_user || '—'}</td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {s.connection_type} · {s.auth_method}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{formatDuration(s.duration_sec)}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {s.files_transferred} ({formatBytes(s.bytes_transferred)})
                    </td>
                    <td className="py-3 px-4 font-medium">
                      <span
                        className={
                          s.status === 'active'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : s.status === 'blocked' || s.status === 'rejected'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'transfers' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Fecha</th>
                <th className="py-3 px-4 font-medium">Archivo</th>
                <th className="py-3 px-4 font-medium">Tamaño</th>
                <th className="py-3 px-4 font-medium">Dirección</th>
                <th className="py-3 px-4 font-medium">Origen</th>
                <th className="py-3 px-4 font-medium">Destino</th>
                <th className="py-3 px-4 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredTransfers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No se registraron transferencias de archivos aún.
                  </td>
                </tr>
              ) : (
                filteredTransfers.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                      {new Date(t.created_at).toLocaleString('es-AR')}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{t.filename}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{formatBytes(t.size_bytes)}</td>
                    <td className="py-3 px-4">{t.direction === 'upload' ? 'Subida' : 'Descarga'}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{t.source_device_id}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{t.target_device_id}</td>
                    <td className="py-3 px-4 font-medium">{t.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'audit' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Fecha</th>
                <th className="py-3 px-4 font-medium">Evento</th>
                <th className="py-3 px-4 font-medium">Severidad</th>
                <th className="py-3 px-4 font-medium">Dispositivo</th>
                <th className="py-3 px-4 font-medium">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredAudit.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Sin eventos de auditoría registrados.
                  </td>
                </tr>
              ) : (
                filteredAudit.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                      {new Date(a.timestamp).toLocaleString('es-AR')}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{a.event_type}</td>
                    <td className="py-3 px-4 font-medium">
                      <span
                        className={
                          a.severity === 'critical'
                            ? 'text-red-600 dark:text-red-400'
                            : a.severity === 'warn'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {a.severity}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {a.device_id || 'Sistema'}
                      {a.actor_device_id ? ` ← ${a.actor_device_id}` : ''}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{a.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
