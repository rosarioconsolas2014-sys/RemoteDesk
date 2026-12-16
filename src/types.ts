export type LanguageCode = 'es' | 'en' | 'pt';
export type ThemeMode = 'light' | 'dark';
export type AccentColorKey = 'cobalt' | 'emerald' | 'indigo' | 'amber';

export type ConnectionState =
  | 'CONNECTING'
  | 'ONLINE'
  | 'RECONNECTING'
  | 'OFFLINE'
  | 'ERROR';

export interface HeartbeatConfig {
  pingIntervalMs: number;
  heartbeatTimeoutMs: number;
  reconnectDelaysMs: number[];
}

export interface SignalingSnapshot {
  state: ConnectionState;
  connectionId: string | null;
  latencyMs: number | null;
  connectedSince: number | null;
  lastPongAt: number | null;
  lastActivityAt: number | null;
  reconnectAttempt: number;
  statusDetail: string;
  errorMessage: string | null;
}

export type NavSection =
  | 'workspace'
  | 'session'
  | 'addressbook'
  | 'history'
  | 'admin'
  | 'settings';

export type DeviceGroup =
  | 'Administración'
  | 'Oficina'
  | 'Soporte técnico'
  | 'Servidores'
  | 'Usuarios'
  | 'Otros';

export interface DevicePermissions {
  screen: boolean;
  mouse: boolean;
  keyboard: boolean;
  files: boolean;
  clipboard: boolean;
}

export interface DeviceRecord {
  id: string;
  name: string;
  hostname: string;
  os: string;
  arch: string;
  ip: string;
  owner_user: string;
  group_name: string;
  description: string;
  favorite: boolean;
  has_unattended_password: boolean;
  permissions: DevicePermissions;
  authorized_peers: string[];
  blocked_peers: string[];
  agent_type: 'browser' | 'windows-native' | string;
  capabilities?: string[];
  online?: boolean;
  connected_at?: number | null;
  last_seen_at: number;
  created_at: number;
}

export interface SessionRecord {
  id: string;
  source_device_id: string;
  target_device_id: string;
  initiator_user: string;
  connection_type: string;
  auth_method: string;
  status: string;
  started_at: number;
  ended_at: number;
  duration_sec: number;
  files_transferred: number;
  bytes_transferred: number;
  notes: string;
}

export interface FileTransferHistoryRecord {
  id: string;
  session_id: string;
  source_device_id: string;
  target_device_id: string;
  filename: string;
  size_bytes: number;
  direction: 'upload' | 'download';
  status: string;
  created_at: number;
}

export interface AuditLogRecord {
  id: number;
  timestamp: number;
  device_id: string;
  actor_device_id: string;
  event_type: string;
  severity: 'info' | 'warn' | 'critical';
  details: string;
}

export interface ActiveSessionState {
  sessionId: string;
  role: 'controller' | 'host';
  peerId: string;
  peerName: string;
  peerAgentType: 'browser' | 'windows-native' | string;
  permissions: DevicePermissions;
  authMethod: string;
  startedAt: number;
}

export interface IncomingSessionRequest {
  sessionId: string;
  sourceId: string;
  sourceName: string;
  sourceOs: string;
  sourceIp: string;
  requestedPermissions: DevicePermissions;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  isInstruction?: boolean;
}

export interface FileTransferTask {
  id: string;
  filename: string;
  totalSize: number;
  transferredBytes: number;
  direction: 'upload' | 'download';
  speedBytesPerSec: number;
  status: 'transferring' | 'paused' | 'completed' | 'cancelled' | 'awaiting-overwrite' | 'error';
  errorMessage?: string;
}

export interface RemoteFileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
}

export interface MonitorInfo {
  index: number;
  name: string;
  primary: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RemoteSystemInfo {
  hostname: string;
  os: string;
  arch: string;
  user: string;
  cpuModel: string;
  cpuCores: number;
  totalMemMb: number;
  freeMemMb: number;
  uptimeSec: number;
  network: Array<{ interface: string; address: string; mac: string }>;
  monitors: MonitorInfo[];
  disks: Array<{ drive: string; usedGb: number; freeGb: number }>;
  processes: Array<{ pid: number; name: string; mem: string; session: string }>;
}

export interface RtcStatsMetrics {
  rttMs: number | null;
  bitrateKbps: number;
  fps: number;
  resolution: string;
  transportType: string;
}

export interface IceConfigResponse {
  stunServers: string[];
  turnUrl: string;
  turnUsername: string;
  turnCredential?: string;
  hasTurnCredential: boolean;
}

export interface LocalPreferences {
  language: LanguageCode;
  theme: ThemeMode;
  accent: AccentColorKey;
  quality: 'auto' | 'high' | 'balanced' | 'low';
  resolutionScale: '1080p' | '720p' | 'native';
  fpsLimit: 15 | 30 | 60;
  remoteAudio: boolean;
  autoStartInfo: boolean;
  signalingUrl: string;
  recentIds: string[];
}
