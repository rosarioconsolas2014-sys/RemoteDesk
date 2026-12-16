import { useEffect, useState } from 'react';
import { Check, Download, Shield, Trash2 } from 'lucide-react';
import { ACCENT_PALETTES } from '../services/deviceIdentity';
import type {
  AccentColorKey,
  DevicePermissions,
  DeviceRecord,
  IceConfigResponse,
  LanguageCode,
  LocalPreferences,
} from '../types';

interface SettingsViewProps {
  myDeviceId: string;
  myDeviceName: string;
  myDeviceRecord: DeviceRecord | null;
  prefs: LocalPreferences;
  onUpdateDeviceName: (name: string) => void;
  onUpdatePrefs: (next: LocalPreferences) => void;
  onRefreshDevices: () => void;
  onOpenAgentModal: () => void;
}

export function SettingsView({
  myDeviceId,
  myDeviceName,
  myDeviceRecord,
  prefs,
  onUpdateDeviceName,
  onUpdatePrefs,
  onRefreshDevices,
  onOpenAgentModal,
}: SettingsViewProps) {
  const [nameInput, setNameInput] = useState(myDeviceName);
  const [unattendedPw, setUnattendedPw] = useState('');
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [perms, setPerms] = useState<DevicePermissions>(
    myDeviceRecord?.permissions || {
      screen: true,
      mouse: true,
      keyboard: true,
      files: true,
      clipboard: true,
    }
  );
  const [stunText, setStunText] = useState('stun:stun.l.google.com:19302\nstun:stun1.l.google.com:19302');
  const [turnUrl, setTurnUrl] = useState('');
  const [turnUsername, setTurnUsername] = useState('');
  const [turnCredential, setTurnCredential] = useState('');
  const [iceSavedMsg, setIceSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (myDeviceRecord?.permissions) {
      setPerms(myDeviceRecord.permissions);
    }
  }, [myDeviceRecord]);

  useEffect(() => {
    fetch('/api/config/ice')
      .then((r) => r.json())
      .then((cfg: IceConfigResponse) => {
        if (Array.isArray(cfg.stunServers)) setStunText(cfg.stunServers.join('\n'));
        setTurnUrl(cfg.turnUrl || '');
        setTurnUsername(cfg.turnUsername || '');
        setTurnCredential(cfg.hasTurnCredential ? '••••••••' : '');
      })
      .catch(() => {});
  }, []);

  const saveUnattendedPassword = async (clear = false) => {
    setPwMessage(null);
    const res = await fetch(`/api/devices/${encodeURIComponent(myDeviceId)}/unattended-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: clear ? null : unattendedPw }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPwMessage(data.error || 'Error al actualizar contraseña');
      return;
    }
    setUnattendedPw('');
    setPwMessage(clear ? 'Contraseña desatendida eliminada.' : 'Contraseña desatendida guardada con cifrado scrypt.');
    onRefreshDevices();
  };

  const togglePerm = async (key: keyof DevicePermissions) => {
    const next = { ...perms, [key]: !perms[key] };
    setPerms(next);
    await fetch(`/api/devices/${encodeURIComponent(myDeviceId)}/permissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ permissions: next }),
    });
    onRefreshDevices();
  };

  const handlePeerAction = async (peerId: string, action: 'revoke' | 'unblock') => {
    await fetch(`/api/devices/${encodeURIComponent(myDeviceId)}/peers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ peerId, action }),
    });
    onRefreshDevices();
  };

  const saveIceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIceSavedMsg(null);
    const stunServers = stunText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch('/api/config/ice', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stunServers, turnUrl, turnUsername, turnCredential }),
    });
    if (res.ok) {
      setIceSavedMsg('Servidores STUN/TURN actualizados.');
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Configuración
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Personalizá la apariencia, calidad de video, servidores STUN/TURN, seguridad y acceso desatendido.
        </p>
      </div>

      {/* General & Appearance */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Identidad, idioma y apariencia
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nombre visible de este equipo
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => onUpdateDeviceName(nameInput)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Aplicar
              </button>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">Idioma</label>
            <select
              value={prefs.language}
              onChange={(e) => onUpdatePrefs({ ...prefs, language: e.target.value as LanguageCode })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="es">Español (predeterminado)</option>
              <option value="en">English</option>
              <option value="pt">Português</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">Tema</label>
            <div className="flex gap-2">
              {(['light', 'dark'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, theme: mode })}
                  className={`flex-1 py-2 rounded-lg border font-medium cursor-pointer ${
                    prefs.theme === mode
                      ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {mode === 'light' ? 'Claro' : 'Oscuro'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">Color principal</label>
            <div className="flex items-center gap-2">
              {(Object.keys(ACCENT_PALETTES) as AccentColorKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, accent: key })}
                  title={ACCENT_PALETTES[key].name}
                  style={{ backgroundColor: ACCENT_PALETTES[key].primary }}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-white cursor-pointer ${
                    prefs.accent === key ? 'ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900' : ''
                  }`}
                >
                  {prefs.accent === key && <Check className="w-4 h-4" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Video & Audio Quality */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Calidad de imagen, resolución y audio remoto
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">Calidad de video</label>
            <select
              value={prefs.quality}
              onChange={(e) => onUpdatePrefs({ ...prefs, quality: e.target.value as LocalPreferences['quality'] })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="auto">Automática (adaptativa)</option>
              <option value="high">Alta (hasta 4.5 Mbps)</option>
              <option value="balanced">Equilibrada (1.5 Mbps)</option>
              <option value="low">Bajo ancho de banda (600 Kbps)</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">Resolución</label>
            <select
              value={prefs.resolutionScale}
              onChange={(e) =>
                onUpdatePrefs({ ...prefs, resolutionScale: e.target.value as LocalPreferences['resolutionScale'] })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="native">Nativa del escritorio</option>
              <option value="1080p">1080p máximo</option>
              <option value="720p">720p optimizada</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">Cuadros por segundo</label>
            <select
              value={prefs.fpsLimit}
              onChange={(e) => onUpdatePrefs({ ...prefs, fpsLimit: Number(e.target.value) as 15 | 30 | 60 })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value={15}>15 FPS</option>
              <option value={30}>30 FPS</option>
              <option value={60}>60 FPS</option>
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={prefs.remoteAudio}
            onChange={(e) => onUpdatePrefs({ ...prefs, remoteAudio: e.target.checked })}
          />
          Habilitar transmisión de audio del sistema cuando el navegador/equipo lo permita
        </label>
      </section>

      {/* Security & Unattended Access */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-slate-600 dark:text-slate-300" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Seguridad, acceso desatendido y permisos
          </h2>
        </div>

        <div className="space-y-3 text-xs">
          <label className="block font-medium text-slate-700 dark:text-slate-300">
            Contraseña de acceso desatendido para este dispositivo ({myDeviceRecord?.has_unattended_password ? 'Activa' : 'No configurada'})
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              value={unattendedPw}
              onChange={(e) => setUnattendedPw(e.target.value)}
              placeholder="Nueva contraseña (mín. 6 caracteres)"
              className="w-full sm:w-72 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={() => saveUnattendedPassword(false)}
              style={{ backgroundColor: 'var(--rd-accent)' }}
              className="px-4 py-2 rounded-lg font-semibold text-white cursor-pointer"
            >
              Establecer contraseña
            </button>
            {myDeviceRecord?.has_unattended_password && (
              <button
                type="button"
                onClick={() => saveUnattendedPassword(true)}
                className="px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 font-medium cursor-pointer"
              >
                Deshabilitar
              </button>
            )}
          </div>
          {pwMessage && <p className="text-emerald-600 dark:text-emerald-400 font-medium">{pwMessage}</p>}
        </div>

        <div className="space-y-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="font-medium text-slate-700 dark:text-slate-300">
            Permisos predeterminados al recibir conexiones:
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'screen' as const, label: 'Pantalla' },
              { key: 'mouse' as const, label: 'Mouse' },
              { key: 'keyboard' as const, label: 'Teclado' },
              { key: 'files' as const, label: 'Archivos' },
              { key: 'clipboard' as const, label: 'Portapapeles' },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => togglePerm(item.key)}
                className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                  perms[item.key]
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500'
                }`}
              >
                {item.label}: {perms[item.key] ? 'Permitido' : 'Bloqueado'}
              </button>
            ))}
          </div>
        </div>

        {/* Authorized & Blocked peers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <div className="font-medium text-slate-700 dark:text-slate-300 mb-2">
              Dispositivos autorizados ({myDeviceRecord?.authorized_peers.length || 0})
            </div>
            {!myDeviceRecord?.authorized_peers.length ? (
              <p className="text-slate-400">Ninguno aún.</p>
            ) : (
              <div className="space-y-1.5">
                {myDeviceRecord.authorized_peers.map((pid) => (
                  <div key={pid} className="flex items-center justify-between py-1">
                    <span className="font-mono">{pid}</span>
                    <button
                      type="button"
                      onClick={() => handlePeerAction(pid, 'revoke')}
                      className="text-red-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Revocar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="font-medium text-slate-700 dark:text-slate-300 mb-2">
              Dispositivos bloqueados ({myDeviceRecord?.blocked_peers.length || 0})
            </div>
            {!myDeviceRecord?.blocked_peers.length ? (
              <p className="text-slate-400">Ninguno bloqueado.</p>
            ) : (
              <div className="space-y-1.5">
                {myDeviceRecord.blocked_peers.map((pid) => (
                  <div key={pid} className="flex items-center justify-between py-1">
                    <span className="font-mono">{pid}</span>
                    <button
                      type="button"
                      onClick={() => handlePeerAction(pid, 'unblock')}
                      className="text-blue-500 hover:underline cursor-pointer"
                    >
                      Desbloquear
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Network: Signaling & STUN/TURN */}
      <form
        onSubmit={saveIceSettings}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
      >
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Red, señalización WebSocket y STUN / TURN
        </h2>

        <div>
          <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Servidor de señalización WebSocket
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={prefs.signalingUrl}
              onChange={(e) => onUpdatePrefs({ ...prefs, signalingUrl: e.target.value })}
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Servidores STUN (uno por línea)
          </label>
          <textarea
            rows={2}
            value={stunText}
            onChange={(e) => setStunText(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Servidor TURN URL</label>
            <input
              type="text"
              value={turnUrl}
              onChange={(e) => setTurnUrl(e.target.value)}
              placeholder="turn:tu-servidor:3478"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Usuario TURN</label>
            <input
              type="text"
              value={turnUsername}
              onChange={(e) => setTurnUsername(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Credencial TURN</label>
            <input
              type="password"
              value={turnCredential}
              onChange={(e) => setTurnCredential(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-emerald-600 dark:text-emerald-400 font-medium">{iceSavedMsg || ''}</span>
          <button
            type="submit"
            style={{ backgroundColor: 'var(--rd-accent)' }}
            className="px-4 py-2 rounded-lg font-semibold text-white cursor-pointer"
          >
            Guardar configuración de red
          </button>
        </div>
      </form>

      {/* Windows Agent & Updates */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Agente nativo Windows 10/11, inicio automático y distribución
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Descargá el paquete nativo con captura Win32, inyección de mouse/teclado, servicio de inicio automático y compilación de RemoteDesk.exe.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAgentModal}
          className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          Descargar paquete Windows
        </button>
      </section>
    </div>
  );
}
