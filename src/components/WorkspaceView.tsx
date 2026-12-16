import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Download,
  KeyRound,
  Link2,
  MonitorUp,
  RefreshCw,
  Star,
  StopCircle,
  Wifi,
  WifiOff,
  Laptop,
  Server,
} from 'lucide-react';
import type { SignalingSnapshot } from '../services/signaling';
import type { DeviceRecord, LanguageCode } from '../types';
import { TRANSLATIONS } from '../i18n/translations';

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatClockTime(ts: number | null | undefined): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleTimeString('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

interface WorkspaceViewProps {
  lang: LanguageCode;
  myDeviceId: string;
  myDeviceName: string;
  signalingSnapshot: SignalingSnapshot;
  devices: DeviceRecord[];
  recentIds: string[];
  isSharingDesktop: boolean;
  inviteLink: { url: string; expiresAt: number } | null;
  pendingConnectMsg: string | null;
  connectError: string | null;
  onConnect: (targetId: string, unattendedPassword?: string) => void;
  onToggleShareDesktop: () => void;
  onCreateInvite: () => void;
  onOpenSettings: () => void;
  onToggleFavorite: (device: DeviceRecord) => void;
  onOpenAgentModal: () => void;
}

export function WorkspaceView({
  lang,
  myDeviceId,
  myDeviceName,
  signalingSnapshot,
  devices,
  recentIds,
  isSharingDesktop,
  inviteLink,
  pendingConnectMsg,
  connectError,
  onConnect,
  onToggleShareDesktop,
  onCreateInvite,
  onOpenSettings,
  onToggleFavorite,
  onOpenAgentModal,
}: WorkspaceViewProps) {
  const t = TRANSLATIONS[lang];
  const [targetId, setTargetId] = useState('');
  const [unattendedPw, setUnattendedPw] = useState('');
  const [showPwField, setShowPwField] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (signalingSnapshot.state !== 'ONLINE' || !signalingSnapshot.connectedSince) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [signalingSnapshot.state, signalingSnapshot.connectedSince]);

  const isOnline = signalingSnapshot.state === 'ONLINE';
  const lastActivityTs = signalingSnapshot.lastPongAt || signalingSnapshot.lastActivityAt;

  const onlinePeers = devices.filter((d) => d.online && d.id !== myDeviceId);
  const favoritePeers = devices.filter((d) => d.favorite && d.id !== myDeviceId);
  const recentDevices = recentIds
    .filter((id) => id !== myDeviceId)
    .map((id) => devices.find((d) => d.id === id) || { id, name: `Equipo ${id}`, os: 'Desconocido', online: false })
    .slice(0, 6);

  const copyDeviceId = async () => {
    try {
      await navigator.clipboard.writeText(myDeviceId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  const copyInviteUrl = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink.url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = targetId.trim();
    if (!cleaned) return;
    onConnect(cleaned, showPwField && unattendedPw ? unattendedPw : undefined);
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {t.thisDeviceId}
              </span>
              <div className="flex items-center gap-2 text-xs font-medium">
                {signalingSnapshot.state === 'ONLINE' ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {t.statusOnline}
                      {signalingSnapshot.latencyMs !== null ? ` · ${signalingSnapshot.latencyMs} ms` : ''}
                    </span>
                  </>
                ) : signalingSnapshot.state === 'CONNECTING' ? (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-amber-600 dark:text-amber-400">{t.statusConnecting}</span>
                  </>
                ) : signalingSnapshot.state === 'RECONNECTING' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-amber-600 dark:text-amber-400">
                      {t.statusReconnecting}
                      {signalingSnapshot.reconnectAttempt > 0 ? ` (#${signalingSnapshot.reconnectAttempt})` : ''}
                    </span>
                  </>
                ) : signalingSnapshot.state === 'ERROR' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                    <span className="text-red-600 dark:text-red-400">{t.statusError}</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-red-500" />
                    <span className="text-red-600 dark:text-red-400">{t.statusOffline}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 py-2 border-y border-slate-100 dark:border-slate-800/80">
              <div>
                <div className="font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
                  {myDeviceId}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {myDeviceName}
                </div>
              </div>
              <button
                type="button"
                onClick={copyDeviceId}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId ? t.copied : t.copyId}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{signalingSnapshot.errorMessage || signalingSnapshot.statusDetail}</span>
              {isOnline && signalingSnapshot.connectedSince && (
                <span>
                  · Conectado: {formatDuration(nowTick - signalingSnapshot.connectedSince)}
                </span>
              )}
              {lastActivityTs && (
                <span>· Última actividad: {formatClockTime(lastActivityTs)}</span>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onToggleShareDesktop}
                className={`flex-1 min-w-[180px] px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                  isSharingDesktop
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isSharingDesktop ? <StopCircle className="w-4 h-4" /> : <MonitorUp className="w-4 h-4" />}
                {isSharingDesktop ? t.stopSharingBtn : t.shareDesktopBtn}
              </button>

              <button
                type="button"
                onClick={onCreateInvite}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Link2 className="w-4 h-4" />
                {t.inviteUserBtn}
              </button>
            </div>

            {inviteLink && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Enlace de invitación de un solo uso (15 min)
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {inviteLink.url}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copyInviteUrl}
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedInvite ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            )}

            <div className="pt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={onOpenAgentModal}
                className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {t.downloadAgentBtn}
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="hover:underline cursor-pointer"
              >
                Seguridad y contraseña desatendida
              </button>
            </div>
          </div>
        </section>

        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-6">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-50 tracking-tight">
              {t.connectTitle}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
              Ingresá el identificador de otra estación conectada o un equipo con el agente nativo de Windows. La conexión requiere autorización explícita o contraseña desatendida configurada.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder={t.connectPlaceholder}
                className="flex-1 px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={!targetId.trim() || !isOnline}
                style={{ backgroundColor: 'var(--rd-accent)' }}
                className="px-6 py-3 rounded-lg text-sm font-semibold text-white hover:opacity-95 disabled:opacity-45 transition-opacity flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{t.connectBtn}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowPwField((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {showPwField ? 'Ocultar contraseña desatendida' : 'Usar contraseña de acceso desatendido'}
              </button>

              {pendingConnectMsg && (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  {pendingConnectMsg}
                </span>
              )}
              {connectError && (
                <span className="text-xs font-medium text-red-600 dark:text-red-400">
                  {connectError}
                </span>
              )}
            </div>

            {showPwField && (
              <input
                type="password"
                value={unattendedPw}
                onChange={(e) => setUnattendedPw(e.target.value)}
                placeholder={t.unattendedOptional}
                className="w-full sm:w-80 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            )}
          </form>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Equipos en línea</div>
              <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {onlinePeers.length}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Favoritos</div>
              <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {favoritePeers.length}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Registrados</div>
              <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {devices.length}
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.onlinePeersTitle}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Presencia verificada en tiempo real por WebSocket
          </span>
        </div>

        {onlinePeers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.noOnlinePeers} Abrí RemoteDesk en otro equipo o pestaña, o iniciá el agente nativo en Windows para verlo conectado aquí.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {onlinePeers.map((peer) => (
              <div
                key={peer.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0">
                      {peer.agent_type === 'windows-native' ? (
                        <Server className="w-4 h-4" />
                      ) : (
                        <Laptop className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {peer.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums">{peer.id}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">
                          {peer.agent_type === 'windows-native' ? 'Agente Win32' : 'WebRTC'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(peer)}
                    aria-label="Favorito"
                    className="p-1.5 text-slate-400 hover:text-amber-500 transition-colors cursor-pointer"
                  >
                    <Star className={`w-4 h-4 ${peer.favorite ? 'fill-amber-500 text-amber-500' : ''}`} />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5 truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      En línea · {peer.os || 'Sistema remoto'} · {formatClockTime(peer.last_seen_at)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetId(peer.id);
                      onConnect(peer.id);
                    }}
                    style={{ color: 'var(--rd-accent)' }}
                    className="font-semibold hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Conectar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.favoriteDevices}
          </h3>
          {favoritePeers.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Marcá equipos con estrella en la libreta o cuando estén en línea para verlos aquí.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {favoritePeers.map((fav) => (
                <div key={fav.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{fav.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                      {fav.id} · {fav.group_name} · {fav.online ? 'En línea' : 'Desconectado'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!fav.online}
                    onClick={() => onConnect(fav.id)}
                    className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    Conectar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.recentDevices}
          </h3>
          {recentDevices.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              {t.noRecentDevices}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentDevices.map((rec) => (
                <div key={rec.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{rec.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                      {rec.id} · {rec.online ? 'En línea' : 'Desconectado'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTargetId(rec.id)}
                    className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    Seleccionar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
