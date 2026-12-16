import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Clipboard,
  Copy,
  File as FileIcon,
  Folder,
  FolderOpen,
  FolderUp,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import type {
  ActiveSessionState,
  ChatMessage,
  FileTransferTask,
  MonitorInfo,
  RemoteFileEntry,
  RemoteSystemInfo,
  RtcStatsMetrics,
} from '../types';

interface LocalFileEntry {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  file: File;
}

interface RemoteSessionViewProps {
  myDeviceId: string;
  myDeviceName: string;
  session: ActiveSessionState;
  remoteStream: MediaStream | null;
  agentFrame: { image: string; width: number; height: number; monitorIndex: number; monitors?: MonitorInfo[] } | null;
  stats: RtcStatsMetrics;
  chatMessages: ChatMessage[];
  transfers: FileTransferTask[];
  remoteFiles: RemoteFileEntry[];
  remoteCurrentPath: string;
  remoteParentPath: string;
  remoteSharedFiles: Array<{ id: string; name: string; size: number; url?: string }>;
  remoteSysInfo: RemoteSystemInfo | null;
  remoteClipboard: string;
  overwritePrompt: { transferId: string; filename: string; size: number } | null;
  onResolveOverwrite: (transferId: string, overwrite: boolean) => void;
  onSendChat: (text: string, isInstruction?: boolean) => void;
  onSendClipboard: (text: string) => void;
  onSendInput: (event: Record<string, unknown>) => void;
  onChangeQuality: (quality: 'auto' | 'high' | 'balanced' | 'low') => void;
  onSelectMonitor: (monitorIndex: number) => void;
  onRequestSysInfo: () => void;
  onListRemoteDir: (dirPath?: string) => void;
  onUploadLocalFiles: (files: File[], targetDir?: string) => void;
  onDownloadRemoteFile: (entry: RemoteFileEntry) => void;
  onPauseResumeTransfer: (transferId: string) => void;
  onCancelTransfer: (transferId: string) => void;
  onEndSession: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

export function RemoteSessionView({
  myDeviceId,
  session,
  remoteStream,
  agentFrame,
  stats,
  chatMessages,
  transfers,
  remoteFiles,
  remoteCurrentPath,
  remoteParentPath,
  remoteSharedFiles,
  remoteSysInfo,
  remoteClipboard,
  overwritePrompt,
  onResolveOverwrite,
  onSendChat,
  onSendClipboard,
  onSendInput,
  onChangeQuality,
  onSelectMonitor,
  onRequestSysInfo,
  onListRemoteDir,
  onUploadLocalFiles,
  onDownloadRemoteFile,
  onPauseResumeTransfer,
  onCancelTransfer,
  onEndSession,
}: RemoteSessionViewProps) {
  const [activeTab, setActiveTab] = useState<'desktop' | 'files' | 'chat' | 'support'>('desktop');
  const [fitMode, setFitMode] = useState<'fit' | 'native'>('fit');
  const [quality, setQuality] = useState<'auto' | 'high' | 'balanced' | 'low'>('auto');
  const [chatInput, setChatInput] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [localFiles, setLocalFiles] = useState<LocalFileEntry[]>([]);
  const [localFolderName, setLocalFolderName] = useState<string>('Archivos seleccionados');
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewportWrapRef = useRef<HTMLDivElement | null>(null);
  const screenSurfaceRef = useRef<HTMLDivElement | null>(null);
  const lastMoveSentRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (videoRef.current && remoteStream) {
      videoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!viewportWrapRef.current) return;
    if (!document.fullscreenElement) {
      await viewportWrapRef.current.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  };

  const getNormalizedCoords = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = screenSurfaceRef.current;
    if (!el) return { nx: 0, ny: 0 };
    const rect = el.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { nx, ny };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (session.role !== 'controller' || !session.permissions.mouse) return;
    const now = performance.now();
    if (now - lastMoveSentRef.current < 35) return;
    lastMoveSentRef.current = now;
    const { nx, ny } = getNormalizedCoords(e);
    onSendInput({ kind: 'mousemove', nx, ny });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    screenSurfaceRef.current?.focus();
    if (session.role !== 'controller' || !session.permissions.mouse) return;
    const { nx, ny } = getNormalizedCoords(e);
    onSendInput({ kind: 'mousedown', button: e.button, nx, ny });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (session.role !== 'controller' || !session.permissions.mouse) return;
    const { nx, ny } = getNormalizedCoords(e);
    onSendInput({ kind: 'mouseup', button: e.button, nx, ny });
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (session.role !== 'controller' || !session.permissions.mouse) return;
    const { nx, ny } = getNormalizedCoords(e);
    onSendInput({ kind: 'dblclick', button: 0, nx, ny });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (session.role !== 'controller' || !session.permissions.mouse) return;
    onSendInput({ kind: 'wheel', deltaY: e.deltaY });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (session.role !== 'controller' || !session.permissions.keyboard) return;
    if (['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
      e.preventDefault();
    }
    onSendInput({
      kind: 'keydown',
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey,
    });
  };

  const handleSyncLocalClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        onSendClipboard(text);
        setClipboardNotice('Portapapeles enviado al equipo remoto.');
        setTimeout(() => setClipboardNotice(null), 2200);
      }
    } catch {
      setClipboardNotice('Permití acceso al portapapeles en el navegador.');
      setTimeout(() => setClipboardNotice(null), 2500);
    }
  };

  const handlePickLocalDirectory = async () => {
    const win = window as unknown as {
      showDirectoryPicker?: () => Promise<{
        name: string;
        values: () => AsyncIterable<{ kind: string; name: string; getFile: () => Promise<File> }>;
      }>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await win.showDirectoryPicker();
        const picked: LocalFileEntry[] = [];
        for await (const entry of dirHandle.values()) {
          if (entry.kind === 'file') {
            const file = await entry.getFile();
            picked.push({
              id: `${file.name}-${file.size}-${file.lastModified}`,
              name: file.name,
              relativePath: `${dirHandle.name}/${file.name}`,
              size: file.size,
              file,
            });
          }
        }
        setLocalFolderName(dirHandle.name);
        setLocalFiles(picked);
        return;
      } catch {
        // user cancelled or fallback to input
      }
    }
    folderInputRef.current?.click();
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const arr: LocalFileEntry[] = Array.from(fileList).map((f) => ({
      id: `${f.name}-${f.size}-${f.lastModified}`,
      name: f.name,
      relativePath: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
      size: f.size,
      file: f,
    }));
    setLocalFiles(arr);
  };

  const handleSendChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatInput.trim(), false);
    setChatInput('');
  };

  const monitors = agentFrame?.monitors || remoteSysInfo?.monitors || [];

  return (
    <div className="space-y-4">
      {/* Session Header & Real Telemetry */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Monitor className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <span className="truncate">{session.peerName}</span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ({session.peerId})
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-0.5 font-mono tabular-nums">
              <span>{session.role === 'controller' ? 'Controlando equipo' : 'Compartiendo mi escritorio'}</span>
              <span aria-hidden="true">·</span>
              <span>{session.peerAgentType === 'windows-native' ? 'Agente Win32' : stats.transportType}</span>
              <span aria-hidden="true">·</span>
              <span>Latencia: {stats.rttMs !== null ? `${stats.rttMs} ms` : '—'}</span>
              <span aria-hidden="true">·</span>
              <span>Vel: {stats.bitrateKbps > 0 ? `${stats.bitrateKbps} kbps` : '—'}</span>
              {stats.resolution && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {stats.resolution} {stats.fps ? `@ ${stats.fps}fps` : ''}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onEndSession}
            className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Finalizar sesión
          </button>
        </div>
      </div>

      {/* Session Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {[
            { id: 'desktop' as const, label: 'Escritorio remoto' },
            { id: 'files' as const, label: `Archivos (${transfers.length})` },
            { id: 'chat' as const, label: `Chat (${chatMessages.length})` },
            { id: 'support' as const, label: 'Soporte técnico' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                if (t.id === 'support') onRequestSysInfo();
                if (t.id === 'files' && session.peerAgentType === 'windows-native' && remoteFiles.length === 0) {
                  onListRemoteDir();
                }
              }}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Permisos activos:{' '}
          {[
            session.permissions.screen && 'Pantalla',
            session.permissions.mouse && 'Mouse',
            session.permissions.keyboard && 'Teclado',
            session.permissions.files && 'Archivos',
            session.permissions.clipboard && 'Portapapeles',
          ]
            .filter(Boolean)
            .join(' · ') || 'Solo lectura'}
        </div>
      </div>

      {/* TAB 1: REMOTE DESKTOP VIEWER */}
      {activeTab === 'desktop' && (
        <div
          ref={viewportWrapRef}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden flex flex-col"
        >
          {/* Viewer Toolbar */}
          <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              {monitors.length > 1 && (
                <select
                  value={agentFrame?.monitorIndex || 0}
                  onChange={(e) => onSelectMonitor(Number(e.target.value))}
                  className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-xs"
                >
                  {monitors.map((m) => (
                    <option key={m.index} value={m.index}>
                      Monitor {m.index + 1} ({m.width}x{m.height})
                    </option>
                  ))}
                </select>
              )}

              <select
                value={quality}
                onChange={(e) => {
                  const q = e.target.value as 'auto' | 'high' | 'balanced' | 'low';
                  setQuality(q);
                  onChangeQuality(q);
                }}
                className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-xs"
              >
                <option value="auto">Calidad: Automática</option>
                <option value="high">Calidad: Alta</option>
                <option value="balanced">Calidad: Equilibrada</option>
                <option value="low">Calidad: Ahorro</option>
              </select>

              <button
                type="button"
                onClick={() => setFitMode((m) => (m === 'fit' ? 'native' : 'fit'))}
                className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                {fitMode === 'fit' ? 'Ajuste automático' : 'Escala 1:1'}
              </button>

              {session.permissions.clipboard && (
                <button
                  type="button"
                  onClick={handleSyncLocalClipboard}
                  className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Clipboard className="w-3.5 h-3.5" />
                  Enviar portapapeles
                </button>
              )}
              {clipboardNotice && <span className="text-emerald-400">{clipboardNotice}</span>}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {session.role === 'controller' && session.permissions.keyboard && (
                <>
                  <button
                    type="button"
                    onClick={() => onSendInput({ kind: 'combo', combo: 'win' })}
                    className="px-2 py-1 rounded bg-slate-800 border border-slate-700 hover:bg-slate-700 font-mono text-[11px] cursor-pointer"
                  >
                    Win
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendInput({ kind: 'combo', combo: 'alt-tab' })}
                    className="px-2 py-1 rounded bg-slate-800 border border-slate-700 hover:bg-slate-700 font-mono text-[11px] cursor-pointer"
                  >
                    Alt+Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendInput({ kind: 'combo', combo: 'ctrl-shift-esc' })}
                    className="px-2 py-1 rounded bg-slate-800 border border-slate-700 hover:bg-slate-700 font-mono text-[11px] cursor-pointer"
                  >
                    Ctrl+Shift+Esc
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={toggleFullscreen}
                className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 hover:bg-slate-700 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                {isFullscreen ? 'Salir' : 'Pantalla completa'}
              </button>
            </div>
          </div>

          {/* Screen Surface */}
          <div
            ref={screenSurfaceRef}
            tabIndex={0}
            onMouseMove={handleMouseMove}
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
            onDoubleClick={handleDoubleClick}
            onWheel={handleWheel}
            onKeyDown={handleKeyDown}
            onContextMenu={(e) => e.preventDefault()}
            className={`relative bg-slate-950 outline-none select-none flex items-center justify-center ${
              fitMode === 'fit' ? 'h-[64vh] min-h-[420px]' : 'overflow-auto max-h-[75vh]'
            }`}
          >
            {session.role === 'host' ? (
              <div className="text-center p-8 max-w-md space-y-3">
                <div className="text-sm font-semibold text-white">
                  Estás compartiendo tu pantalla con {session.peerName} ({session.peerId})
                </div>
                <p className="text-xs text-slate-400">
                  La transmisión WebRTC está activa. Podés finalizar la sesión en cualquier momento desde el botón rojo superior.
                </p>
              </div>
            ) : !session.permissions.screen ? (
              <div className="text-center p-8 text-xs text-amber-400 flex flex-col items-center gap-2">
                <ShieldAlert className="w-6 h-6" />
                El equipo remoto deshabilitó el permiso de visualización de pantalla.
              </div>
            ) : agentFrame?.image ? (
              <img
                src={`data:image/jpeg;base64,${agentFrame.image}`}
                alt="Escritorio remoto Win32"
                draggable={false}
                className={fitMode === 'fit' ? 'max-w-full max-h-full object-contain' : 'max-w-none'}
              />
            ) : remoteStream ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                className={fitMode === 'fit' ? 'w-full h-full object-contain' : 'max-w-none'}
              />
            ) : (
              <div className="text-center p-8 space-y-2">
                <div className="text-sm font-medium text-slate-200">
                  Esperando flujo de pantalla desde {session.peerName}...
                </div>
                <p className="text-xs text-slate-400 max-w-md">
                  Si el equipo remoto es otro navegador, debe aceptar compartir su pantalla en el selector del sistema. Si es un Agente Windows nativo, los cuadros Win32 comenzarán automáticamente.
                </p>
              </div>
            )}
          </div>

          {remoteClipboard && (
            <div className="px-4 py-2 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-3 text-xs text-slate-300">
              <span className="truncate">
                Portapapeles remoto recibido: <code className="text-slate-100">{remoteClipboard}</code>
              </span>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(remoteClipboard).catch(() => {})}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 shrink-0 cursor-pointer"
              >
                Copiar al mío
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DUAL-PANE FILE MANAGER */}
      {activeTab === 'files' && (
        <div className="space-y-4">
          {!session.permissions.files ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6 text-xs text-amber-700 dark:text-amber-300">
              La transferencia de archivos no está autorizada en los permisos actuales de esta sesión.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* LEFT PANE: MY COMPUTER */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      IZQUIERDA · Mi computadora
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                      {localFolderName}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => handleFilesSelected(e.target.files)}
                    />
                    <input
                      ref={folderInputRef}
                      type="file"
                      multiple
                      {...({ webkitdirectory: '' } as Record<string, string>)}
                      className="hidden"
                      onChange={(e) => handleFilesSelected(e.target.files)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Elegir archivos
                    </button>
                    <button
                      type="button"
                      onClick={handlePickLocalDirectory}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Carpeta
                    </button>
                    {localFiles.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUploadLocalFiles(
                            localFiles.map((f) => f.file),
                            remoteCurrentPath || undefined
                          )
                        }
                        style={{ backgroundColor: 'var(--rd-accent)' }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FolderUp className="w-3.5 h-3.5" />
                        Enviar todo
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-3 min-h-[280px] max-h-[380px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {localFiles.length === 0 ? (
                    <div className="py-12 text-center text-slate-400">
                      Seleccioná archivos o una carpeta completa de tu computadora para transferir al equipo remoto.
                    </div>
                  ) : (
                    localFiles.map((item) => (
                      <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate text-slate-800 dark:text-slate-200">{item.relativePath}</span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="font-mono text-slate-500 tabular-nums">{formatBytes(item.size)}</span>
                          <button
                            type="button"
                            onClick={() => onUploadLocalFiles([item.file], remoteCurrentPath || undefined)}
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-blue-600 dark:text-blue-400 cursor-pointer"
                            title="Subir al equipo remoto"
                          >
                            <ArrowUpFromLine className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* RIGHT PANE: REMOTE COMPUTER */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      DERECHA · Computadora remota ({session.peerName})
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {session.peerAgentType === 'windows-native'
                        ? remoteCurrentPath || 'Directorio de usuario'
                        : 'Archivos recibidos / compartidos en sesión'}
                    </div>
                  </div>
                  {session.peerAgentType === 'windows-native' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {remoteParentPath && (
                        <button
                          type="button"
                          onClick={() => onListRemoteDir(remoteParentPath)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer"
                        >
                          Subir nivel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onListRemoteDir(remoteCurrentPath || undefined)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                        title="Actualizar carpeta remota"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-3 min-h-[280px] max-h-[380px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {session.peerAgentType === 'windows-native' ? (
                    remoteFiles.length === 0 ? (
                      <div className="py-12 text-center text-slate-400">
                        Cargando sistema de archivos remoto...
                      </div>
                    ) : (
                      remoteFiles.map((entry) => (
                        <div key={entry.path} className="py-2 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => (entry.isDirectory ? onListRemoteDir(entry.path) : undefined)}
                            className={`flex items-center gap-2 min-w-0 text-left ${
                              entry.isDirectory ? 'cursor-pointer font-medium text-blue-600 dark:text-blue-400' : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {entry.isDirectory ? (
                              <Folder className="w-4 h-4 shrink-0" />
                            ) : (
                              <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">{entry.name}</span>
                          </button>
                          <div className="flex items-center gap-2 shrink-0">
                            {!entry.isDirectory && (
                              <>
                                <span className="font-mono text-slate-500 tabular-nums">{formatBytes(entry.size)}</span>
                                <button
                                  type="button"
                                  onClick={() => onDownloadRemoteFile(entry)}
                                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                                  title="Descargar a mi computadora"
                                >
                                  <ArrowDownToLine className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))
                    )
                  ) : remoteSharedFiles.length === 0 ? (
                    <div className="py-12 text-center text-slate-400">
                      Los archivos enviados o recibidos entre navegadores aparecerán aquí listos para descargar.
                    </div>
                  ) : (
                    remoteSharedFiles.map((rf) => (
                      <div key={rf.id} className="py-2 flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">{rf.name}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-slate-500 tabular-nums">{formatBytes(rf.size)}</span>
                          {rf.url && (
                            <a
                              href={rf.url}
                              download={rf.name}
                              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 font-medium"
                            >
                              Guardar
                            </a>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Active & Completed Transfers Queue */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Cola y progreso de transferencias
            </h3>
            {transfers.length === 0 ? (
              <p className="text-xs text-slate-400">No hay transferencias en esta sesión aún.</p>
            ) : (
              <div className="space-y-2.5">
                {transfers.map((tr) => {
                  const pct = tr.totalSize > 0 ? Math.min(100, Math.round((tr.transferredBytes / tr.totalSize) * 100)) : 0;
                  return (
                    <div key={tr.id} className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {tr.direction === 'upload' ? '↑ ' : '↓ '}
                          {tr.filename}
                        </div>
                        <div className="flex items-center gap-3 font-mono tabular-nums text-slate-500 shrink-0">
                          <span>
                            {formatBytes(tr.transferredBytes)} / {formatBytes(tr.totalSize)} ({pct}%)
                          </span>
                          {tr.status === 'transferring' && (
                            <span>{formatBytes(tr.speedBytesPerSec)}/s</span>
                          )}
                          <span className="capitalize">{tr.status}</span>
                          {(tr.status === 'transferring' || tr.status === 'paused') && (
                            <>
                              <button
                                type="button"
                                onClick={() => onPauseResumeTransfer(tr.id)}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title={tr.status === 'paused' ? 'Reanudar' : 'Pausar'}
                              >
                                {tr.status === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => onCancelTransfer(tr.id)}
                                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-red-500 cursor-pointer"
                                title="Cancelar"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full transition-all duration-150"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: tr.status === 'cancelled' || tr.status === 'error' ? '#dc2626' : 'var(--rd-accent)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: REMOTE CHAT */}
      {activeTab === 'chat' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col h-[500px]">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Chat en vivo con {session.peerName}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Por favor, confirmá el diálogo en pantalla',
                'Revisando configuración de red',
                'Transferencia finalizada',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onSendChat(preset, true)}
                  className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {chatMessages.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-16">
                Escribí un mensaje o enviá una instrucción al usuario remoto.
              </div>
            ) : (
              chatMessages.map((msg) => {
                const mine = msg.senderId === myDeviceId;
                return (
                  <div key={msg.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[75%] rounded-xl px-3.5 py-2.5 text-xs space-y-1 ${
                        mine
                          ? 'text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      }`}
                      style={mine ? { backgroundColor: 'var(--rd-accent)' } : undefined}
                    >
                      <div className="flex items-center justify-between gap-4 text-[10px] opacity-80">
                        <span>{mine ? 'Tú' : msg.senderName}</span>
                        <span className="font-mono">{new Date(msg.timestamp).toLocaleTimeString('es-AR')}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(msg.text).catch(() => {});
                          setCopiedMsgId(msg.id);
                          setTimeout(() => setCopiedMsgId(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 text-[10px] opacity-80 hover:opacity-100 cursor-pointer"
                      >
                        {copiedMsgId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedMsgId === msg.id ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={handleSendChatSubmit} className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Escribí un mensaje para el usuario remoto..."
              className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              style={{ backgroundColor: 'var(--rd-accent)' }}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Enviar
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: TECH SUPPORT / SYSTEM DIAGNOSTICS */}
      {activeTab === 'support' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Terminal className="w-4 h-4" />
              Información del sistema y diagnóstico de conectividad
            </h2>
            <button
              type="button"
              onClick={onRequestSysInfo}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Consultar equipo remoto
            </button>
          </div>

          {!remoteSysInfo ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Presioná "Consultar equipo remoto" para obtener hardware, red, espacio en disco, monitores y procesos activos en tiempo real.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                  <div className="text-slate-500 dark:text-slate-400">Equipo y sistema</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{remoteSysInfo.hostname}</div>
                  <div>SO: {remoteSysInfo.os} ({remoteSysInfo.arch})</div>
                  <div>Usuario activo: {remoteSysInfo.user}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                  <div className="text-slate-500 dark:text-slate-400">Procesador y Memoria RAM</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{remoteSysInfo.cpuModel}</div>
                  <div className="font-mono tabular-nums">Núcleos: {remoteSysInfo.cpuCores}</div>
                  <div className="font-mono tabular-nums">
                    RAM Libre: {remoteSysInfo.freeMemMb} MB / {remoteSysInfo.totalMemMb} MB
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                  <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    Conectividad y monitores
                  </div>
                  <div className="font-mono tabular-nums">
                    RTT: {stats.rttMs !== null ? `${stats.rttMs} ms` : 'N/D'} · {stats.transportType}
                  </div>
                  <div>
                    IPs: {remoteSysInfo.network.map((n) => `${n.address} (${n.interface})`).join(', ') || 'Red WebRTC'}
                  </div>
                  <div>Monitores detectados: {remoteSysInfo.monitors.length || 1}</div>
                </div>
              </div>

              {remoteSysInfo.disks.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs space-y-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">Unidades de almacenamiento</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono tabular-nums">
                    {remoteSysInfo.disks.map((disk) => (
                      <div key={disk.drive} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                        <div className="font-semibold">{disk.drive}</div>
                        <div className="text-slate-500">Libre: {disk.freeGb} GB · Usado: {disk.usedGb} GB</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {remoteSysInfo.processes.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
                    Procesos activos (solo lectura)
                  </div>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 px-4">PID</th>
                        <th className="py-2 px-4">Proceso</th>
                        <th className="py-2 px-4">Sesión</th>
                        <th className="py-2 px-4 text-right">Memoria</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                      {remoteSysInfo.processes.map((p) => (
                        <tr key={`${p.pid}-${p.name}`}>
                          <td className="py-2 px-4">{p.pid}</td>
                          <td className="py-2 px-4 font-sans">{p.name}</td>
                          <td className="py-2 px-4 font-sans">{p.session}</td>
                          <td className="py-2 px-4 text-right">{p.mem}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Overwrite Confirmation Modal */}
      {overwritePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Confirmar sobrescritura de archivo
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              El archivo <strong>{overwritePrompt.filename}</strong> ({formatBytes(overwritePrompt.size)}) ya existe en el destino. ¿Deseás sobrescribirlo?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => onResolveOverwrite(overwritePrompt.transferId, false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Omitir
              </button>
              <button
                type="button"
                onClick={() => onResolveOverwrite(overwritePrompt.transferId, true)}
                style={{ backgroundColor: 'var(--rd-accent)' }}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              >
                Sobrescribir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
