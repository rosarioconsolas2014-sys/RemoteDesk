import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  History,
  Home,
  Menu,
  Monitor,
  Moon,
  Settings,
  Shield,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { AddressBookView } from './components/AddressBookView';
import { AdminPanelView } from './components/AdminPanelView';
import { AgentDownloadModal } from './components/AgentDownloadModal';
import { BrandLogo } from './components/BrandLogo';
import { ConsentModal } from './components/ConsentModal';
import { HistoryAuditView } from './components/HistoryAuditView';
import { RemoteSessionView } from './components/RemoteSessionView';
import { SettingsView } from './components/SettingsView';
import { WorkspaceView } from './components/WorkspaceView';
import { TRANSLATIONS } from './i18n/translations';
import {
  applyThemeAndAccent,
  detectBrowserOs,
  getLocalDeviceName,
  getOrCreateDeviceId,
  loadPreferences,
  savePreferences,
  setLocalDeviceName,
} from './services/deviceIdentity';
import { signalingClient, type SignalingSnapshot } from './services/signaling';
import { RtcPeerManager } from './services/webrtcSession';
import type {
  ActiveSessionState,
  AuditLogRecord,
  ChatMessage,
  DevicePermissions,
  DeviceRecord,
  FileTransferHistoryRecord,
  FileTransferTask,
  IncomingSessionRequest,
  LocalPreferences,
  MonitorInfo,
  NavSection,
  RemoteFileEntry,
  RemoteSystemInfo,
  RtcStatsMetrics,
  SessionRecord,
} from './types';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export default function App() {
  const [myDeviceId] = useState(() => getOrCreateDeviceId());
  const [myDeviceName, setMyDeviceNameState] = useState(() => getLocalDeviceName());
  const [prefs, setPrefs] = useState<LocalPreferences>(() => loadPreferences());
  const [activeNav, setActiveNav] = useState<NavSection>('workspace');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [signalingSnapshot, setSignalingSnapshot] = useState<SignalingSnapshot>(() =>
    signalingClient.getSnapshot()
  );

  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [transfersHistory, setTransfersHistory] = useState<FileTransferHistoryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState<{ url: string; expiresAt: number } | null>(null);
  const [pendingConnectMsg, setPendingConnectMsg] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [incomingRequest, setIncomingRequest] = useState<IncomingSessionRequest | null>(null);

  // Active Session State
  const [activeSession, setActiveSession] = useState<ActiveSessionState | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [agentFrame, setAgentFrame] = useState<{
    image: string;
    width: number;
    height: number;
    monitorIndex: number;
    monitors?: MonitorInfo[];
  } | null>(null);
  const [rtcStats, setRtcStats] = useState<RtcStatsMetrics>({
    rttMs: null,
    bitrateKbps: 0,
    fps: 0,
    resolution: '',
    transportType: 'WebRTC',
  });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [transferTasks, setTransferTasks] = useState<FileTransferTask[]>([]);
  const [remoteFiles, setRemoteFiles] = useState<RemoteFileEntry[]>([]);
  const [remoteCurrentPath, setRemoteCurrentPath] = useState('');
  const [remoteParentPath, setRemoteParentPath] = useState('');
  const [remoteSharedFiles, setRemoteSharedFiles] = useState<
    Array<{ id: string; name: string; size: number; url?: string }>
  >([]);
  const [remoteSysInfo, setRemoteSysInfo] = useState<RemoteSystemInfo | null>(null);
  const [remoteClipboard, setRemoteClipboard] = useState('');
  const [overwritePrompt, setOverwritePrompt] = useState<{
    transferId: string;
    filename: string;
    size: number;
  } | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const [isSharingDesktop, setIsSharingDesktop] = useState(false);
  const rtcRef = useRef<RtcPeerManager | null>(null);
  const activeSessionRef = useRef<ActiveSessionState | null>(null);
  const prefsRef = useRef<LocalPreferences>(prefs);
  const myDeviceNameRef = useRef<string>(myDeviceName);
  const wsLatencyRef = useRef<number | null>(signalingSnapshot.latencyMs);

  // Chunked file transfer runtime buffers
  const uploadControlRef = useRef(
    new Map<string, { file: File; paused: boolean; cancelled: boolean; offset: number; startedAt: number }>()
  );
  const incomingBuffersRef = useRef(
    new Map<
      string,
      {
        filename: string;
        totalSize: number;
        chunks: Uint8Array[];
        receivedBytes: number;
        startedAt: number;
        awaitingOverwrite?: boolean;
      }
    >()
  );
  const remoteSharedFilesRef = useRef(remoteSharedFiles);
  useEffect(() => {
    remoteSharedFilesRef.current = remoteSharedFiles;
  }, [remoteSharedFiles]);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  useEffect(() => {
    prefsRef.current = prefs;
    applyThemeAndAccent(prefs.theme, prefs.accent);
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    myDeviceNameRef.current = myDeviceName;
    signalingClient.updateName(myDeviceName);
  }, [myDeviceName]);

  const t = TRANSLATIONS[prefs.language];

  const fetchAllData = useCallback(async () => {
    try {
      const [devRes, sesRes, trRes, audRes] = await Promise.all([
        fetch('/api/devices'),
        fetch('/api/sessions'),
        fetch('/api/transfers'),
        fetch('/api/audit'),
      ]);
      if (devRes.ok) {
        const d = await devRes.json();
        setDevices(d.devices || []);
      }
      if (sesRes.ok) {
        const s = await sesRes.json();
        setSessions(s.sessions || []);
      }
      if (trRes.ok) {
        const tr = await trRes.json();
        setTransfersHistory(tr.transfers || []);
      }
      if (audRes.ok) {
        const au = await audRes.json();
        setAuditLogs(au.logs || []);
      }
    } catch {
      // ignore transient poll error
    }
  }, []);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const cleanupSession = useCallback(() => {
    if (rtcRef.current) {
      rtcRef.current.close();
      rtcRef.current = null;
    }
    setActiveSession(null);
    setRemoteStream(null);
    setAgentFrame(null);
    setChatMessages([]);
    setRemoteFiles([]);
    setRemoteCurrentPath('');
    setRemoteParentPath('');
    setRemoteSysInfo(null);
    setRemoteClipboard('');
    setOverwritePrompt(null);
    setRtcStats({ rttMs: null, bitrateKbps: 0, fps: 0, resolution: '', transportType: 'WebRTC' });
    fetchAllData();
  }, [fetchAllData]);

  const stopLocalShare = useCallback(() => {
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    setIsSharingDesktop(false);
  }, []);

  const ensureHostMedia = useCallback(async (): Promise<MediaStream | null> => {
    if (localStreamRef.current && localStreamRef.current.active) {
      return localStreamRef.current;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: prefsRef.current.fpsLimit || 30,
        },
        audio: prefsRef.current.remoteAudio,
      });
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopLocalShare();
        if (activeSessionRef.current?.role === 'host') {
          signalingClient.send({ type: 'session:end', sessionId: activeSessionRef.current.sessionId, reason: 'El anfitrión detuvo la compartición de pantalla' });
          cleanupSession();
        }
      });
      localStreamRef.current = stream;
      setIsSharingDesktop(true);
      return stream;
    } catch {
      return null;
    }
  }, [cleanupSession, stopLocalShare]);

  const sendSessionPayload = useCallback((payload: Record<string, unknown>) => {
    if (rtcRef.current?.sendData(payload)) {
      return;
    }
    const ses = activeSessionRef.current;
    if (ses) {
      signalingClient.send({ ...payload, sessionId: ses.sessionId });
    }
  }, []);

  const handleIncomingDataPayload = useCallback(
    (msg: Record<string, unknown>) => {
      const ses = activeSessionRef.current;
      if (!ses) return;
      const type = String(msg.type || '');

      if (type === 'session:chat') {
        const entry: ChatMessage = {
          id: String(msg.id || crypto.randomUUID()),
          senderId: String(msg.senderId || ses.peerId),
          senderName: String(msg.senderName || ses.peerName),
          text: String(msg.text || ''),
          timestamp: Number(msg.timestamp || Date.now()),
          isInstruction: Boolean(msg.isInstruction),
        };
        setChatMessages((prev) => (prev.some((m) => m.id === entry.id) ? prev : [...prev, entry]));
      } else if (type === 'session:clipboard') {
        setRemoteClipboard(String(msg.text || ''));
      } else if (type === 'agent:sysinfo-req') {
        // Respond with browser hardware/OS snapshot when acting as browser host
        const nav = navigator as Navigator & { deviceMemory?: number };
        sendSessionPayload({
          type: 'agent:sysinfo-res',
          info: {
            hostname: window.location.hostname,
            os: detectBrowserOs(),
            arch: navigator.platform || 'Web',
            user: myDeviceName,
            cpuModel: 'Navegador Web (Sandbox)',
            cpuCores: navigator.hardwareConcurrency || 4,
            totalMemMb: (nav.deviceMemory || 8) * 1024,
            freeMemMb: Math.round(((nav.deviceMemory || 8) * 1024) / 2),
            uptimeSec: Math.round(performance.now() / 1000),
            network: [{ interface: 'WebRTC/WebSocket', address: window.location.host, mac: '—' }],
            monitors: [{ index: 0, name: 'Pantalla principal', primary: true, x: 0, y: 0, width: window.screen.width, height: window.screen.height }],
            disks: [],
            processes: [],
          } satisfies RemoteSystemInfo,
        });
      } else if (type === 'agent:sysinfo-res' && msg.info) {
        setRemoteSysInfo(msg.info as RemoteSystemInfo);
      } else if (type === 'session:file-meta') {
        const transferId = String(msg.transferId || '');
        const filename = String(msg.filename || 'archivo.bin');
        const totalSize = Number(msg.totalSize || 0);
        const alreadyExists = remoteSharedFilesRef.current.some((f) => f.name === filename);

        incomingBuffersRef.current.set(transferId, {
          filename,
          totalSize,
          chunks: [],
          receivedBytes: 0,
          startedAt: Date.now(),
          awaitingOverwrite: alreadyExists,
        });

        setTransferTasks((prev) => [
          {
            id: transferId,
            filename,
            totalSize,
            transferredBytes: 0,
            direction: 'download',
            speedBytesPerSec: 0,
            status: alreadyExists ? 'awaiting-overwrite' : 'transferring',
          },
          ...prev.filter((t) => t.id !== transferId),
        ]);

        if (alreadyExists) {
          setOverwritePrompt({ transferId, filename, size: totalSize });
        } else {
          sendSessionPayload({ type: 'session:file-ack', transferId, accepted: true, offset: 0 });
        }
      } else if (type === 'session:file-ack') {
        const transferId = String(msg.transferId || '');
        const ctrl = uploadControlRef.current.get(transferId);
        if (!ctrl) return;
        if (!msg.accepted) {
          ctrl.cancelled = true;
          setTransferTasks((prev) =>
            prev.map((t) => (t.id === transferId ? { ...t, status: 'cancelled' } : t))
          );
          return;
        }
        // Start/resume sending chunks
        void pumpFileUpload(transferId);
      } else if (type === 'session:file-chunk') {
        const transferId = String(msg.transferId || '');
        const buf = incomingBuffersRef.current.get(transferId);
        if (!buf || buf.awaitingOverwrite) return;
        const chunkBytes = base64ToUint8Array(String(msg.data || ''));
        buf.chunks.push(chunkBytes);
        buf.receivedBytes += chunkBytes.byteLength;
        const elapsed = Math.max(0.2, (Date.now() - buf.startedAt) / 1000);
        const speed = Math.round(buf.receivedBytes / elapsed);
        const eof = Boolean(msg.eof);

        setTransferTasks((prev) =>
          prev.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  transferredBytes: buf.receivedBytes,
                  speedBytesPerSec: speed,
                  status: eof ? 'completed' : 'transferring',
                }
              : t
          )
        );

        if (eof) {
          const blob = new Blob(buf.chunks as BlobPart[]);
          const url = URL.createObjectURL(blob);
          setRemoteSharedFiles((prev) => [
            { id: transferId, name: buf.filename, size: buf.totalSize, url },
            ...prev.filter((f) => f.name !== buf.filename),
          ]);
          incomingBuffersRef.current.delete(transferId);
        }
      } else if (type === 'agent:file-pull-chunk') {
        const transferId = String(msg.transferId || '');
        const filename = String(msg.filename || 'archivo.bin');
        const totalSize = Number(msg.totalSize || 0);
        if (!incomingBuffersRef.current.has(transferId)) {
          incomingBuffersRef.current.set(transferId, {
            filename,
            totalSize,
            chunks: [],
            receivedBytes: 0,
            startedAt: Date.now(),
          });
        }
        const buf = incomingBuffersRef.current.get(transferId)!;
        const chunkBytes = base64ToUint8Array(String(msg.data || ''));
        buf.chunks.push(chunkBytes);
        buf.receivedBytes += chunkBytes.byteLength;
        const elapsed = Math.max(0.2, (Date.now() - buf.startedAt) / 1000);
        const speed = Math.round(buf.receivedBytes / elapsed);
        const eof = Boolean(msg.eof);

        setTransferTasks((prev) => {
          const exists = prev.some((t) => t.id === transferId);
          const updated: FileTransferTask = {
            id: transferId,
            filename,
            totalSize,
            transferredBytes: buf.receivedBytes,
            direction: 'download',
            speedBytesPerSec: speed,
            status: eof ? 'completed' : 'transferring',
          };
          return exists ? prev.map((t) => (t.id === transferId ? updated : t)) : [updated, ...prev];
        });

        if (eof) {
          const blob = new Blob(buf.chunks as BlobPart[]);
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          incomingBuffersRef.current.delete(transferId);
          fetch('/api/transfers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: transferId,
              session_id: ses.sessionId,
              source_device_id: ses.peerId,
              target_device_id: myDeviceId,
              filename,
              size_bytes: totalSize,
              direction: 'download',
              status: 'completed',
            }),
          }).catch(() => {});
        }
      } else if (type === 'session:file-cancel') {
        const transferId = String(msg.transferId || '');
        const ctrl = uploadControlRef.current.get(transferId);
        if (ctrl) ctrl.cancelled = true;
        incomingBuffersRef.current.delete(transferId);
        setTransferTasks((prev) =>
          prev.map((t) => (t.id === transferId ? { ...t, status: 'cancelled' } : t))
        );
      }
    },
    [myDeviceId, myDeviceName, sendSessionPayload]
  );

  const pumpFileUpload = async (transferId: string) => {
    const ctrl = uploadControlRef.current.get(transferId);
    const ses = activeSessionRef.current;
    if (!ctrl || !ses) return;

    const chunkSize = 48 * 1024;
    while (ctrl.offset < ctrl.file.size && !ctrl.cancelled && !ctrl.paused) {
      const slice = ctrl.file.slice(ctrl.offset, ctrl.offset + chunkSize);
      const ab = await slice.arrayBuffer();
      const b64 = arrayBufferToBase64(ab);
      const nextOffset = ctrl.offset + ab.byteLength;
      const eof = nextOffset >= ctrl.file.size;

      if (ses.peerAgentType === 'windows-native') {
        signalingClient.send({
          type: 'agent:file-push-chunk',
          sessionId: ses.sessionId,
          transferId,
          filename: ctrl.file.name,
          targetDir: remoteCurrentPath || undefined,
          offset: ctrl.offset,
          data: b64,
          eof,
        });
      } else {
        sendSessionPayload({
          type: 'session:file-chunk',
          transferId,
          offset: ctrl.offset,
          data: b64,
          eof,
        });
      }

      ctrl.offset = nextOffset;
      const elapsed = Math.max(0.2, (Date.now() - ctrl.startedAt) / 1000);
      const speed = Math.round(ctrl.offset / elapsed);

      setTransferTasks((prev) =>
        prev.map((t) =>
          t.id === transferId
            ? {
                ...t,
                transferredBytes: ctrl.offset,
                speedBytesPerSec: speed,
                status: eof ? 'completed' : ctrl.paused ? 'paused' : 'transferring',
              }
            : t
        )
      );

      if (eof) {
        fetch('/api/transfers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: transferId,
            session_id: ses.sessionId,
            source_device_id: myDeviceId,
            target_device_id: ses.peerId,
            filename: ctrl.file.name,
            size_bytes: ctrl.file.size,
            direction: 'upload',
            status: 'completed',
          }),
        }).catch(() => {});
        uploadControlRef.current.delete(transferId);
      }

      await new Promise((r) => setTimeout(r, 12));
    }
  };

  const setupWebRtcForSession = useCallback(
    async (ses: ActiveSessionState) => {
      if (ses.peerAgentType === 'windows-native') {
        // Native Windows agent streams Win32 frames and FS over WebSocket session relay
        return;
      }

      let hostStream: MediaStream | null = null;
      if (ses.role === 'host') {
        hostStream = await ensureHostMedia();
      }

      const rtc = new RtcPeerManager();
      rtcRef.current = rtc;
      await rtc.init(
        ses.role,
        {
          onIceCandidate: (candidate) => {
            signalingClient.send({ type: 'rtc:ice-candidate', sessionId: ses.sessionId, candidate });
          },
          onRemoteStream: (stream) => {
            setRemoteStream(stream);
          },
          onDataMessage: (raw) => {
            try {
              handleIncomingDataPayload(JSON.parse(raw));
            } catch {
              // ignore
            }
          },
          onDataOpen: () => {
            // DataChannel open
          },
          onStats: (st) => setRtcStats(st),
          onConnectionType: (connType) => {
            signalingClient.send({ type: 'rtc:connection-type', sessionId: ses.sessionId, connectionType: connType });
          },
          onStateChange: (state) => {
            if (state === 'failed' || state === 'disconnected') {
              // keep session alive for reconnect or manual termination
            }
          },
        },
        hostStream
      );

      if (ses.role === 'controller') {
        const offer = await rtc.createOffer();
        signalingClient.send({ type: 'rtc:offer', sessionId: ses.sessionId, offer });
      }
    },
    [ensureHostMedia, handleIncomingDataPayload]
  );

  const wsCallbacksRef = useRef({
    cleanupSession,
    fetchAllData,
    handleIncomingDataPayload,
    setupWebRtcForSession,
  });

  useEffect(() => {
    wsCallbacksRef.current = {
      cleanupSession,
      fetchAllData,
      handleIncomingDataPayload,
      setupWebRtcForSession,
    };
  }, [cleanupSession, fetchAllData, handleIncomingDataPayload, setupWebRtcForSession]);

  // Connect Signaling WebSocket once per deviceId + signalingUrl (never tear down on state/latency updates)
  useEffect(() => {
    const unsubStatus = signalingClient.onStatus((snapshot) => {
      wsLatencyRef.current = snapshot.latencyMs;
      setSignalingSnapshot(snapshot);
    });

    const unsubMsg = signalingClient.onMessage(async (msg) => {
      const type = String(msg.type || '');
      const cbs = wsCallbacksRef.current;

      if (type === 'registered') {
        cbs.fetchAllData();
      } else if (type === 'device:presence') {
        const targetDevId = String(msg.deviceId || '');
        if (!targetDevId) return;
        const isOnline = Boolean(msg.online);
        let foundInState = false;
        setDevices((prev) => {
          const exists = prev.some((d) => d.id === targetDevId);
          foundInState = exists;
          if (!exists) return prev;
          return prev.map((d) => {
            if (d.id !== targetDevId) return d;
            return {
              ...d,
              online: isOnline,
              name: msg.name ? String(msg.name) : d.name,
              os: msg.os ? String(msg.os) : d.os,
              ip: msg.ip ? String(msg.ip) : d.ip,
              agent_type: msg.agentType ? String(msg.agentType) : d.agent_type,
              connected_at: isOnline
                ? typeof msg.connectedAt === 'number'
                  ? msg.connectedAt
                  : d.connected_at || Date.now()
                : null,
              last_seen_at:
                typeof msg.lastSeenAt === 'number' ? msg.lastSeenAt : d.last_seen_at,
            };
          });
        });
        if (!foundInState) {
          cbs.fetchAllData();
        }
      } else if (type === 'invite:created') {
        const url = `${window.location.origin}/?connect=${encodeURIComponent(
          String(msg.hostDeviceId)
        )}&invite=${encodeURIComponent(String(msg.token))}`;
        setInviteLink({ url, expiresAt: Number(msg.expiresAt) });
      } else if (type === 'session:pending') {
        setPendingConnectMsg(`Esperando autorización en ${msg.targetName} (${msg.targetId})...`);
        setConnectError(null);
      } else if (type === 'session:error' || type === 'session:rejected') {
        setPendingConnectMsg(null);
        setConnectError(String(msg.message || msg.reason || 'No se pudo iniciar la sesión.'));
        cbs.fetchAllData();
      } else if (type === 'session:incoming') {
        setIncomingRequest({
          sessionId: String(msg.sessionId),
          sourceId: String(msg.sourceId),
          sourceName: String(msg.sourceName || msg.sourceId),
          sourceOs: String(msg.sourceOs || ''),
          sourceIp: String(msg.sourceIp || ''),
          requestedPermissions: msg.requestedPermissions as DevicePermissions,
        });
      } else if (type === 'session:accepted') {
        setPendingConnectMsg(null);
        setConnectError(null);
        const targetId = String(msg.targetId);
        setPrefs((prev) => ({
          ...prev,
          recentIds: [targetId, ...prev.recentIds.filter((x) => x !== targetId)].slice(0, 10),
        }));
        const ses: ActiveSessionState = {
          sessionId: String(msg.sessionId),
          role: 'controller',
          peerId: targetId,
          peerName: String(msg.targetName || targetId),
          peerAgentType: String(msg.targetAgentType || 'browser'),
          permissions: msg.permissions as DevicePermissions,
          authMethod: String(msg.authMethod || 'interactive'),
          startedAt: Date.now(),
        };
        setActiveSession(ses);
        activeSessionRef.current = ses;
        setActiveNav('session');
        await cbs.setupWebRtcForSession(ses);
        cbs.fetchAllData();
      } else if (type === 'session:started-host') {
        const ses: ActiveSessionState = {
          sessionId: String(msg.sessionId),
          role: 'host',
          peerId: String(msg.sourceId),
          peerName: String(msg.sourceName || msg.sourceId),
          peerAgentType: 'browser',
          permissions: msg.permissions as DevicePermissions,
          authMethod: String(msg.authMethod || 'interactive'),
          startedAt: Date.now(),
        };
        setActiveSession(ses);
        activeSessionRef.current = ses;
        setActiveNav('session');
        await cbs.setupWebRtcForSession(ses);
        cbs.fetchAllData();
      } else if (type === 'session:ended') {
        cbs.cleanupSession();
        setActiveNav('workspace');
      } else if (type === 'session:permissions-updated') {
        setActiveSession((prev) =>
          prev && prev.sessionId === msg.sessionId ? { ...prev, permissions: msg.permissions as DevicePermissions } : prev
        );
      } else if (type === 'rtc:offer' && rtcRef.current && msg.offer) {
        const answer = await rtcRef.current.handleOffer(msg.offer as RTCSessionDescriptionInit);
        signalingClient.send({ type: 'rtc:answer', sessionId: msg.sessionId, answer });
      } else if (type === 'rtc:answer' && rtcRef.current && msg.answer) {
        await rtcRef.current.handleAnswer(msg.answer as RTCSessionDescriptionInit);
      } else if (type === 'rtc:ice-candidate' && rtcRef.current && msg.candidate) {
        await rtcRef.current.addIceCandidate(msg.candidate as RTCIceCandidateInit);
      } else if (type === 'agent:frame') {
        setAgentFrame({
          image: String(msg.image || ''),
          width: Number(msg.width || 1280),
          height: Number(msg.height || 720),
          monitorIndex: Number(msg.monitorIndex || 0),
          monitors: Array.isArray(msg.monitors) ? (msg.monitors as MonitorInfo[]) : undefined,
        });
        setRtcStats((prev) => ({
          ...prev,
          resolution: `${msg.width}x${msg.height}`,
          transportType: 'Agente Win32',
          rttMs: wsLatencyRef.current,
        }));
      } else if (type === 'agent:fs-list-res') {
        if (!msg.error) {
          setRemoteCurrentPath(String(msg.currentPath || ''));
          setRemoteParentPath(String(msg.parentPath || ''));
          setRemoteFiles((msg.items as RemoteFileEntry[]) || []);
        }
      } else if (
        type === 'session:chat' ||
        type === 'session:clipboard' ||
        type === 'agent:sysinfo-req' ||
        type === 'agent:sysinfo-res' ||
        type === 'session:file-meta' ||
        type === 'session:file-ack' ||
        type === 'session:file-chunk' ||
        type === 'session:file-cancel' ||
        type === 'agent:file-pull-chunk'
      ) {
        cbs.handleIncomingDataPayload(msg);
      }
    });

    signalingClient.connect(prefs.signalingUrl, myDeviceId, myDeviceNameRef.current);

    return () => {
      unsubStatus();
      unsubMsg();
      signalingClient.disconnect();
    };
  }, [myDeviceId, prefs.signalingUrl]);

  // Auto-join if opened with ?connect=...&invite=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connectId = params.get('connect');
    const inviteToken = params.get('invite');
    if (connectId && inviteToken && signalingSnapshot.state === 'ONLINE') {
      signalingClient.send({
        type: 'session:request',
        targetId: connectId,
        inviteToken,
        initiatorUser: myDeviceName,
        requestedPermissions: { screen: true, mouse: true, keyboard: true, files: true, clipboard: true },
      });
      window.history.replaceState({}, '', '/');
    }
  }, [myDeviceName, signalingSnapshot.state]);

  const handleConnect = (targetId: string, unattendedPassword?: string) => {
    setConnectError(null);
    setPendingConnectMsg(null);
    signalingClient.send({
      type: 'session:request',
      targetId,
      unattendedPassword,
      initiatorUser: myDeviceName,
      requestedPermissions: {
        screen: true,
        mouse: true,
        keyboard: true,
        files: true,
        clipboard: true,
      },
    });
  };

  const handleRespondConsent = (
    sessionId: string,
    accept: boolean,
    grantedPermissions: DevicePermissions,
    rememberPeer: boolean,
    blockPeer: boolean
  ) => {
    setIncomingRequest(null);
    signalingClient.send({
      type: 'session:respond',
      sessionId,
      accept,
      grantedPermissions,
      rememberPeer,
      blockPeer,
    });
  };

  const handleToggleShareDesktop = async () => {
    if (isSharingDesktop) {
      stopLocalShare();
      if (activeSession?.role === 'host') {
        signalingClient.send({ type: 'session:end', sessionId: activeSession.sessionId, reason: 'El anfitrión dejó de compartir' });
        cleanupSession();
      }
    } else {
      await ensureHostMedia();
    }
  };

  const handleToggleFavorite = async (device: DeviceRecord) => {
    await fetch('/api/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: device.id, favorite: !device.favorite }),
    });
    fetchAllData();
  };

  const handleUploadLocalFiles = async (files: File[], targetDir?: string) => {
    const ses = activeSessionRef.current;
    if (!ses) return;

    for (const file of files) {
      const transferId = `tr_${crypto.randomUUID().slice(0, 10)}`;
      uploadControlRef.current.set(transferId, {
        file,
        paused: false,
        cancelled: false,
        offset: 0,
        startedAt: Date.now(),
      });
      setTransferTasks((prev) => [
        {
          id: transferId,
          filename: file.name,
          totalSize: file.size,
          transferredBytes: 0,
          direction: 'upload',
          speedBytesPerSec: 0,
          status: 'transferring',
        },
        ...prev,
      ]);

      if (ses.peerAgentType === 'windows-native') {
        void pumpFileUpload(transferId);
        void targetDir;
      } else {
        sendSessionPayload({
          type: 'session:file-meta',
          transferId,
          filename: file.name,
          totalSize: file.size,
        });
      }
    }
  };

  const handleResolveOverwrite = (transferId: string, overwrite: boolean) => {
    setOverwritePrompt(null);
    const buf = incomingBuffersRef.current.get(transferId);
    if (!buf) return;
    if (!overwrite) {
      incomingBuffersRef.current.delete(transferId);
      setTransferTasks((prev) =>
        prev.map((t) => (t.id === transferId ? { ...t, status: 'cancelled' } : t))
      );
      sendSessionPayload({ type: 'session:file-ack', transferId, accepted: false });
      return;
    }
    buf.awaitingOverwrite = false;
    setTransferTasks((prev) =>
      prev.map((t) => (t.id === transferId ? { ...t, status: 'transferring' } : t))
    );
    sendSessionPayload({ type: 'session:file-ack', transferId, accepted: true, offset: 0 });
  };

  const myDeviceRecord = devices.find((d) => d.id === myDeviceId) || null;

  const navItems: Array<{ id: NavSection; label: string; icon: typeof Home; badge?: string }> = [
    { id: 'workspace', label: t.navWorkspace, icon: Home },
    { id: 'session', label: t.navSession, icon: Monitor, badge: activeSession ? 'Activa' : undefined },
    { id: 'addressbook', label: t.navAddressBook, icon: BookOpen },
    { id: 'history', label: t.navHistory, icon: History },
    { id: 'admin', label: t.navAdmin, icon: Shield },
    { id: 'settings', label: t.navSettings, icon: Settings },
  ];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center">
          <BrandLogo />
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
                style={active ? { backgroundColor: 'var(--rd-accent)' } : undefined}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.badge && (
                  <span className="font-mono text-[10px] opacity-90">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1">
          <div className="text-slate-500 dark:text-slate-400">Mi ID</div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {myDeviceId}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{myDeviceName}</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <BrandLogo />
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                      active ? 'text-white' : 'text-slate-600 dark:text-slate-400'
                    }`}
                    style={active ? { backgroundColor: 'var(--rd-accent)' } : undefined}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3 zones) */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer"
              aria-label="Menú"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-medium text-slate-600 dark:text-slate-300 truncate">
              {navItems.find((n) => n.id === activeNav)?.label}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' }))}
              aria-label="Cambiar tema"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {prefs.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Visible Active Control / Sharing Security Indicator */}
        {(activeSession || isSharingDesktop) && (
          <div className="px-4 sm:px-8 py-2.5 bg-amber-500/15 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
              <span>
                {activeSession
                  ? `${t.activeControlWarning} (${activeSession.peerName} · ${activeSession.peerId})`
                  : 'Estás compartiendo la pantalla de este equipo'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (activeSession) {
                  signalingClient.send({ type: 'session:end', sessionId: activeSession.sessionId });
                  cleanupSession();
                }
                stopLocalShare();
              }}
              className="px-3 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              {t.terminateNow}
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {activeNav === 'workspace' && (
            <WorkspaceView
              lang={prefs.language}
              myDeviceId={myDeviceId}
              myDeviceName={myDeviceName}
              signalingSnapshot={signalingSnapshot}
              devices={devices}
              recentIds={prefs.recentIds}
              isSharingDesktop={isSharingDesktop}
              inviteLink={inviteLink}
              pendingConnectMsg={pendingConnectMsg}
              connectError={connectError}
              onConnect={handleConnect}
              onToggleShareDesktop={handleToggleShareDesktop}
              onCreateInvite={() => signalingClient.send({ type: 'invite:create' })}
              onOpenSettings={() => setActiveNav('settings')}
              onToggleFavorite={handleToggleFavorite}
              onOpenAgentModal={() => setAgentModalOpen(true)}
            />
          )}

          {activeNav === 'session' && (
            activeSession ? (
              <RemoteSessionView
                myDeviceId={myDeviceId}
                myDeviceName={myDeviceName}
                session={activeSession}
                remoteStream={remoteStream}
                agentFrame={agentFrame}
                stats={rtcStats}
                chatMessages={chatMessages}
                transfers={transferTasks}
                remoteFiles={remoteFiles}
                remoteCurrentPath={remoteCurrentPath}
                remoteParentPath={remoteParentPath}
                remoteSharedFiles={remoteSharedFiles}
                remoteSysInfo={remoteSysInfo}
                remoteClipboard={remoteClipboard}
                overwritePrompt={overwritePrompt}
                onResolveOverwrite={handleResolveOverwrite}
                onSendChat={(text, isInstruction) => {
                  const entry: ChatMessage = {
                    id: crypto.randomUUID(),
                    senderId: myDeviceId,
                    senderName: myDeviceName,
                    text,
                    timestamp: Date.now(),
                    isInstruction,
                  };
                  setChatMessages((prev) => [...prev, entry]);
                  sendSessionPayload({ type: 'session:chat', ...entry });
                }}
                onSendClipboard={(text) => {
                  sendSessionPayload({ type: 'session:clipboard', text });
                }}
                onSendInput={(event) => {
                  if (activeSession.peerAgentType === 'windows-native') {
                    signalingClient.send({ type: 'agent:input', sessionId: activeSession.sessionId, event });
                  } else {
                    sendSessionPayload({ type: 'session:pointer', event });
                  }
                }}
                onChangeQuality={(q) => {
                  if (activeSession.peerAgentType === 'windows-native') {
                    const qMap = { auto: 65, high: 85, balanced: 60, low: 35 };
                    const fpsMap = { auto: 14, high: 20, balanced: 12, low: 6 };
                    signalingClient.send({
                      type: 'agent:quality',
                      sessionId: activeSession.sessionId,
                      quality: qMap[q],
                      fps: fpsMap[q],
                    });
                  } else {
                    rtcRef.current?.updateVideoBitrate(q);
                  }
                }}
                onSelectMonitor={(monitorIndex) => {
                  signalingClient.send({
                    type: 'agent:monitor-select',
                    sessionId: activeSession.sessionId,
                    monitorIndex,
                  });
                }}
                onRequestSysInfo={() => {
                  if (activeSession.peerAgentType === 'windows-native') {
                    signalingClient.send({ type: 'agent:sysinfo-req', sessionId: activeSession.sessionId });
                  } else {
                    sendSessionPayload({ type: 'agent:sysinfo-req' });
                  }
                }}
                onListRemoteDir={(dirPath) => {
                  signalingClient.send({
                    type: 'agent:fs-list-req',
                    sessionId: activeSession.sessionId,
                    path: dirPath,
                  });
                }}
                onUploadLocalFiles={handleUploadLocalFiles}
                onDownloadRemoteFile={(entry) => {
                  const transferId = `tr_${crypto.randomUUID().slice(0, 10)}`;
                  signalingClient.send({
                    type: 'agent:file-pull-req',
                    sessionId: activeSession.sessionId,
                    transferId,
                    path: entry.path,
                    offset: 0,
                  });
                }}
                onPauseResumeTransfer={(transferId) => {
                  const ctrl = uploadControlRef.current.get(transferId);
                  if (!ctrl) return;
                  ctrl.paused = !ctrl.paused;
                  setTransferTasks((prev) =>
                    prev.map((t) =>
                      t.id === transferId ? { ...t, status: ctrl.paused ? 'paused' : 'transferring' } : t
                    )
                  );
                  if (!ctrl.paused) {
                    void pumpFileUpload(transferId);
                  }
                }}
                onCancelTransfer={(transferId) => {
                  const ctrl = uploadControlRef.current.get(transferId);
                  if (ctrl) ctrl.cancelled = true;
                  uploadControlRef.current.delete(transferId);
                  sendSessionPayload({ type: 'session:file-cancel', transferId });
                  setTransferTasks((prev) =>
                    prev.map((t) => (t.id === transferId ? { ...t, status: 'cancelled' } : t))
                  );
                }}
                onEndSession={() => {
                  signalingClient.send({ type: 'session:end', sessionId: activeSession.sessionId });
                  cleanupSession();
                  setActiveNav('workspace');
                }}
              />
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  No hay una sesión remota activa
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Iniciá una conexión desde la pantalla de Inicio o seleccioná un equipo en línea de la Libreta para abrir el visor remoto, transferencia de archivos, chat y herramientas de soporte.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveNav('workspace')}
                  style={{ backgroundColor: 'var(--rd-accent)' }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
                >
                  Ir a Inicio
                </button>
              </div>
            )
          )}

          {activeNav === 'addressbook' && (
            <AddressBookView
              devices={devices}
              myDeviceId={myDeviceId}
              onRefresh={fetchAllData}
              onConnect={(id) => handleConnect(id)}
              onToggleFavorite={handleToggleFavorite}
            />
          )}

          {activeNav === 'history' && (
            <HistoryAuditView
              sessions={sessions}
              transfers={transfersHistory}
              auditLogs={auditLogs}
              onRefresh={fetchAllData}
            />
          )}

          {activeNav === 'admin' && (
            <AdminPanelView adminToken={adminToken} onSetAdminToken={setAdminToken} />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              myDeviceId={myDeviceId}
              myDeviceName={myDeviceName}
              myDeviceRecord={myDeviceRecord}
              prefs={prefs}
              onUpdateDeviceName={(name) => {
                setLocalDeviceName(name);
                setMyDeviceNameState(name);
                signalingClient.updateName(name);
                fetchAllData();
              }}
              onUpdatePrefs={setPrefs}
              onRefreshDevices={fetchAllData}
              onOpenAgentModal={() => setAgentModalOpen(true)}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {incomingRequest && (
        <ConsentModal request={incomingRequest} onRespond={handleRespondConsent} />
      )}
      {agentModalOpen && (
        <AgentDownloadModal onClose={() => setAgentModalOpen(false)} />
      )}
    </div>
  );
}
