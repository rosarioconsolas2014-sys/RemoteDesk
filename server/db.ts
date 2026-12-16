import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashSecret, verifySecret } from './security.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'remotedesk.db');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    hostname TEXT NOT NULL DEFAULT '',
    os TEXT NOT NULL DEFAULT '',
    arch TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    owner_user TEXT NOT NULL DEFAULT '',
    group_name TEXT NOT NULL DEFAULT 'Otros',
    description TEXT NOT NULL DEFAULT '',
    favorite INTEGER NOT NULL DEFAULT 0,
    unattended_hash TEXT NOT NULL DEFAULT '',
    unattended_salt TEXT NOT NULL DEFAULT '',
    permissions_json TEXT NOT NULL DEFAULT '{"screen":true,"mouse":true,"keyboard":true,"files":true,"clipboard":true}',
    authorized_peers_json TEXT NOT NULL DEFAULT '[]',
    blocked_peers_json TEXT NOT NULL DEFAULT '[]',
    agent_type TEXT NOT NULL DEFAULT 'browser',
    last_seen_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    source_device_id TEXT NOT NULL,
    target_device_id TEXT NOT NULL,
    initiator_user TEXT NOT NULL DEFAULT '',
    connection_type TEXT NOT NULL DEFAULT 'webrtc-p2p',
    auth_method TEXT NOT NULL DEFAULT 'interactive',
    status TEXT NOT NULL DEFAULT 'pending',
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL DEFAULT 0,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    files_transferred INTEGER NOT NULL DEFAULT 0,
    bytes_transferred INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS file_transfers (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    source_device_id TEXT NOT NULL,
    target_device_id TEXT NOT NULL,
    filename TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    direction TEXT NOT NULL DEFAULT 'upload',
    status TEXT NOT NULL DEFAULT 'completed',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp INTEGER NOT NULL,
    device_id TEXT NOT NULL DEFAULT '',
    actor_device_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info',
    details TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export interface DevicePermissions {
  screen: boolean;
  mouse: boolean;
  keyboard: boolean;
  files: boolean;
  clipboard: boolean;
}

export interface DeviceRow {
  id: string;
  name: string;
  hostname: string;
  os: string;
  arch: string;
  ip: string;
  owner_user: string;
  group_name: string;
  description: string;
  favorite: number;
  unattended_hash: string;
  unattended_salt: string;
  permissions_json: string;
  authorized_peers_json: string;
  blocked_peers_json: string;
  agent_type: string;
  last_seen_at: number;
  created_at: number;
}

export interface PublicDevice {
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
  agent_type: string;
  last_seen_at: number;
  created_at: number;
}

export function sanitizePermissions(input?: Partial<DevicePermissions>): DevicePermissions {
  return {
    screen: input?.screen !== false,
    mouse: input?.mouse !== false,
    keyboard: input?.keyboard !== false,
    files: input?.files !== false,
    clipboard: input?.clipboard !== false,
  };
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function toPublicDevice(row: DeviceRow): PublicDevice {
  return {
    id: row.id,
    name: row.name,
    hostname: row.hostname,
    os: row.os,
    arch: row.arch,
    ip: row.ip,
    owner_user: row.owner_user,
    group_name: row.group_name,
    description: row.description,
    favorite: row.favorite === 1,
    has_unattended_password: Boolean(row.unattended_hash && row.unattended_salt),
    permissions: sanitizePermissions(safeParseJson(row.permissions_json, {})),
    authorized_peers: safeParseJson<string[]>(row.authorized_peers_json, []),
    blocked_peers: safeParseJson<string[]>(row.blocked_peers_json, []),
    agent_type: row.agent_type || 'browser',
    last_seen_at: row.last_seen_at,
    created_at: row.created_at,
  };
}

export function getDeviceById(id: string): DeviceRow | null {
  const row = db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as DeviceRow | undefined;
  return row ?? null;
}

export function listDevices(): PublicDevice[] {
  const rows = db.prepare('SELECT * FROM devices ORDER BY favorite DESC, last_seen_at DESC, created_at DESC').all() as unknown as DeviceRow[];
  return rows.map(toPublicDevice);
}

export function upsertDevice(input: {
  id: string;
  name?: string;
  hostname?: string;
  os?: string;
  arch?: string;
  ip?: string;
  owner_user?: string;
  group_name?: string;
  description?: string;
  favorite?: boolean;
  agent_type?: string;
  last_seen_at?: number;
  permissions?: Partial<DevicePermissions>;
}): PublicDevice {
  const existing = getDeviceById(input.id);
  const now = Date.now();
  if (!existing) {
    const perms = JSON.stringify(sanitizePermissions(input.permissions));
    db.prepare(`
      INSERT INTO devices (
        id, name, hostname, os, arch, ip, owner_user, group_name, description,
        favorite, permissions_json, agent_type, last_seen_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id,
      input.name || `Equipo ${input.id}`,
      input.hostname || '',
      input.os || '',
      input.arch || '',
      input.ip || '',
      input.owner_user || '',
      input.group_name || 'Otros',
      input.description || '',
      input.favorite ? 1 : 0,
      perms,
      input.agent_type || 'browser',
      input.last_seen_at ?? now,
      now
    );
  } else {
    const perms = input.permissions
      ? JSON.stringify(sanitizePermissions({ ...safeParseJson(existing.permissions_json, {}), ...input.permissions }))
      : existing.permissions_json;
    db.prepare(`
      UPDATE devices SET
        name = ?,
        hostname = ?,
        os = ?,
        arch = ?,
        ip = ?,
        owner_user = ?,
        group_name = ?,
        description = ?,
        favorite = ?,
        permissions_json = ?,
        agent_type = ?,
        last_seen_at = ?
      WHERE id = ?
    `).run(
      input.name ?? existing.name,
      input.hostname ?? existing.hostname,
      input.os ?? existing.os,
      input.arch ?? existing.arch,
      input.ip ?? existing.ip,
      input.owner_user ?? existing.owner_user,
      input.group_name ?? existing.group_name,
      input.description ?? existing.description,
      input.favorite !== undefined ? (input.favorite ? 1 : 0) : existing.favorite,
      perms,
      input.agent_type ?? existing.agent_type,
      input.last_seen_at ?? existing.last_seen_at,
      input.id
    );
  }
  return toPublicDevice(getDeviceById(input.id)!);
}

export function deleteDevice(id: string): boolean {
  const res = db.prepare('DELETE FROM devices WHERE id = ?').run(id);
  return res.changes > 0;
}

export function setDeviceUnattendedPassword(id: string, password: string | null): boolean {
  const existing = getDeviceById(id);
  if (!existing) return false;
  if (!password) {
    db.prepare('UPDATE devices SET unattended_hash = ?, unattended_salt = ? WHERE id = ?').run('', '', id);
    return true;
  }
  const { hash, salt } = hashSecret(password);
  db.prepare('UPDATE devices SET unattended_hash = ?, unattended_salt = ? WHERE id = ?').run(hash, salt, id);
  return true;
}

export function verifyDeviceUnattendedPassword(id: string, candidate: string): boolean {
  const existing = getDeviceById(id);
  if (!existing || !existing.unattended_hash || !existing.unattended_salt) return false;
  return verifySecret(candidate, existing.unattended_hash, existing.unattended_salt);
}

export function addAuthorizedPeer(deviceId: string, peerId: string): PublicDevice | null {
  const existing = getDeviceById(deviceId);
  if (!existing) return null;
  const auth = new Set(safeParseJson<string[]>(existing.authorized_peers_json, []));
  auth.add(peerId);
  const blocked = safeParseJson<string[]>(existing.blocked_peers_json, []).filter((p) => p !== peerId);
  db.prepare('UPDATE devices SET authorized_peers_json = ?, blocked_peers_json = ? WHERE id = ?').run(
    JSON.stringify([...auth]),
    JSON.stringify(blocked),
    deviceId
  );
  return toPublicDevice(getDeviceById(deviceId)!);
}

export function revokeAuthorizedPeer(deviceId: string, peerId: string): PublicDevice | null {
  const existing = getDeviceById(deviceId);
  if (!existing) return null;
  const auth = safeParseJson<string[]>(existing.authorized_peers_json, []).filter((p) => p !== peerId);
  db.prepare('UPDATE devices SET authorized_peers_json = ? WHERE id = ?').run(JSON.stringify(auth), deviceId);
  return toPublicDevice(getDeviceById(deviceId)!);
}

export function blockPeer(deviceId: string, peerId: string): PublicDevice | null {
  const existing = getDeviceById(deviceId);
  if (!existing) return null;
  const blocked = new Set(safeParseJson<string[]>(existing.blocked_peers_json, []));
  blocked.add(peerId);
  const auth = safeParseJson<string[]>(existing.authorized_peers_json, []).filter((p) => p !== peerId);
  db.prepare('UPDATE devices SET authorized_peers_json = ?, blocked_peers_json = ? WHERE id = ?').run(
    JSON.stringify(auth),
    JSON.stringify([...blocked]),
    deviceId
  );
  return toPublicDevice(getDeviceById(deviceId)!);
}

export function unblockPeer(deviceId: string, peerId: string): PublicDevice | null {
  const existing = getDeviceById(deviceId);
  if (!existing) return null;
  const blocked = safeParseJson<string[]>(existing.blocked_peers_json, []).filter((p) => p !== peerId);
  db.prepare('UPDATE devices SET blocked_peers_json = ? WHERE id = ?').run(JSON.stringify(blocked), deviceId);
  return toPublicDevice(getDeviceById(deviceId)!);
}

export function createSessionRecord(input: {
  id: string;
  source_device_id: string;
  target_device_id: string;
  initiator_user?: string;
  connection_type?: string;
  auth_method?: string;
  status: string;
  notes?: string;
}): void {
  db.prepare(`
    INSERT INTO sessions (
      id, source_device_id, target_device_id, initiator_user,
      connection_type, auth_method, status, started_at, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.id,
    input.source_device_id,
    input.target_device_id,
    input.initiator_user || '',
    input.connection_type || 'webrtc-p2p',
    input.auth_method || 'interactive',
    input.status,
    Date.now(),
    input.notes || ''
  );
}

export function updateSessionStatus(
  id: string,
  updates: { status?: string; connection_type?: string; ended_at?: number; notes?: string }
): void {
  const current = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
    | { id: string; started_at: number; status: string; connection_type: string; ended_at: number; notes: string }
    | undefined;
  if (!current) return;
  const endedAt = updates.ended_at ?? (updates.status && updates.status !== 'active' && updates.status !== 'pending' ? Date.now() : current.ended_at);
  const durationSec = endedAt > 0 ? Math.max(0, Math.round((endedAt - current.started_at) / 1000)) : 0;
  db.prepare(`
    UPDATE sessions SET status = ?, connection_type = ?, ended_at = ?, duration_sec = ?, notes = ?
    WHERE id = ?
  `).run(
    updates.status ?? current.status,
    updates.connection_type ?? current.connection_type,
    endedAt,
    durationSec,
    updates.notes ?? current.notes,
    id
  );
}

export function recordFileTransfer(input: {
  id: string;
  session_id: string;
  source_device_id: string;
  target_device_id: string;
  filename: string;
  size_bytes: number;
  direction: 'upload' | 'download';
  status: string;
}): void {
  db.prepare(`
    INSERT INTO file_transfers (id, session_id, source_device_id, target_device_id, filename, size_bytes, direction, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.id,
    input.session_id,
    input.source_device_id,
    input.target_device_id,
    input.filename,
    input.size_bytes,
    input.direction,
    input.status,
    Date.now()
  );
  if (input.status === 'completed' && input.session_id) {
    db.prepare(`
      UPDATE sessions SET files_transferred = files_transferred + 1, bytes_transferred = bytes_transferred + ?
      WHERE id = ?
    `).run(input.size_bytes, input.session_id);
  }
}

export function listSessions(limit = 200): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM sessions ORDER BY started_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
}

export function listFileTransfers(limit = 200): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM file_transfers ORDER BY created_at DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
}

export function writeAuditLog(input: {
  device_id?: string;
  actor_device_id?: string;
  event_type: string;
  severity?: 'info' | 'warn' | 'critical';
  details: string;
}): void {
  db.prepare(`
    INSERT INTO audit_logs (timestamp, device_id, actor_device_id, event_type, severity, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(Date.now(), input.device_id || '', input.actor_device_id || '', input.event_type, input.severity || 'info', input.details);
}

export function listAuditLogs(limit = 250): Array<Record<string, unknown>> {
  return db.prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?').all(limit) as Array<Record<string, unknown>>;
}

export function getAppConfigValue(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setAppConfigValue(key: string, value: string): void {
  db.prepare(`
    INSERT INTO app_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

export interface NetworkIceConfig {
  stunServers: string[];
  turnUrl: string;
  turnUsername: string;
  turnCredential: string;
}

const DEFAULT_ICE_CONFIG: NetworkIceConfig = {
  stunServers: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
  turnUrl: '',
  turnUsername: '',
  turnCredential: '',
};

export function getIceConfig(): NetworkIceConfig {
  const raw = getAppConfigValue('ice_config');
  if (!raw) return DEFAULT_ICE_CONFIG;
  return { ...DEFAULT_ICE_CONFIG, ...safeParseJson<Partial<NetworkIceConfig>>(raw, {}) };
}

export function setIceConfig(cfg: NetworkIceConfig): NetworkIceConfig {
  const sanitized: NetworkIceConfig = {
    stunServers: Array.isArray(cfg.stunServers) && cfg.stunServers.length > 0 ? cfg.stunServers.slice(0, 6) : DEFAULT_ICE_CONFIG.stunServers,
    turnUrl: typeof cfg.turnUrl === 'string' ? cfg.turnUrl.trim() : '',
    turnUsername: typeof cfg.turnUsername === 'string' ? cfg.turnUsername.trim() : '',
    turnCredential: typeof cfg.turnCredential === 'string' ? cfg.turnCredential.trim() : '',
  };
  setAppConfigValue('ice_config', JSON.stringify(sanitized));
  return sanitized;
}

export function isAdminConfigured(): boolean {
  if (process.env.REMOTEDESK_ADMIN_PASSCODE && process.env.REMOTEDESK_ADMIN_PASSCODE.trim().length > 0) {
    return true;
  }
  return Boolean(getAppConfigValue('admin_pass_hash') && getAppConfigValue('admin_pass_salt'));
}

export function hasEnvAdminPasscode(): boolean {
  return Boolean(process.env.REMOTEDESK_ADMIN_PASSCODE && process.env.REMOTEDESK_ADMIN_PASSCODE.trim().length > 0);
}

export function claimInitialAdminPasscode(passcode: string): boolean {
  if (isAdminConfigured()) return false;
  const { hash, salt } = hashSecret(passcode);
  setAppConfigValue('admin_pass_hash', hash);
  setAppConfigValue('admin_pass_salt', salt);
  return true;
}

export function verifyAdminPasscode(candidate: string): boolean {
  const envPass = process.env.REMOTEDESK_ADMIN_PASSCODE;
  if (envPass && envPass.trim().length > 0) {
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(envPass.trim(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  const hash = getAppConfigValue('admin_pass_hash');
  const salt = getAppConfigValue('admin_pass_salt');
  if (!hash || !salt) return false;
  return verifySecret(candidate, hash, salt);
}

db.prepare("UPDATE sessions SET status = 'interrupted', ended_at = ? WHERE status IN ('active', 'pending')").run(Date.now());
