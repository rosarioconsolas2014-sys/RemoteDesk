import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  addAuthorizedPeer,
  blockPeer,
  claimInitialAdminPasscode,
  createSessionRecord,
  deleteDevice,
  getDeviceById,
  getIceConfig,
  hasEnvAdminPasscode,
  isAdminConfigured,
  listAuditLogs,
  listDevices,
  listFileTransfers,
  listSessions,
  recordFileTransfer,
  revokeAuthorizedPeer,
  sanitizePermissions,
  setDeviceUnattendedPassword,
  setIceConfig,
  unblockPeer,
  updateSessionStatus,
  upsertDevice,
  verifyAdminPasscode,
  verifyDeviceUnattendedPassword,
  writeAuditLog,
  type DevicePermissions,
} from './server/db.ts';
import {
  checkRateLimit,
  clearFailedAttempts,
  recordFailedAttempt,
  signAdminToken,
  verifyAdminToken,
} from './server/security.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';
const HEARTBEAT_TIMEOUT_MS = Math.max(15000, Number(process.env.REMOTEDESK_HEARTBEAT_TIMEOUT_MS) || 45000);
const HEARTBEAT_SWEEP_MS = Math.max(5000, Number(process.env.REMOTEDESK_HEARTBEAT_SWEEP_MS) || 15000);

interface ConnectedClient {
  connectionId: string;
  ws: WebSocket;
  deviceId: string;
  ip: string;
  name: string;
  os: string;
  agentType: 'browser' | 'windows-native';
  capabilities: string[];
  connectedAt: number;
  lastSeenAt: number;
  replaced: boolean;
}

interface ActiveSession {
  id: string;
  sourceId: string;
  targetId: string;
  status: 'pending' | 'active';
  permissions: DevicePermissions;
  authMethod: 'interactive' | 'unattended' | 'invite';
  startedAt: number;
}

interface InviteEntry {
  token: string;
  hostDeviceId: string;
  expiresAt: number;
}

const connectedClients = new Map<string, ConnectedClient>();
const activeSessions = new Map<string, ActiveSession>();
const inviteTokens = new Map<string, InviteEntry>();

function getClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress?.replace('::ffff:', '') || '';
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastPresence(deviceId: string, online: boolean): void {
  const client = connectedClients.get(deviceId);
  const now = Date.now();
  const msg = JSON.stringify({
    type: 'device:presence',
    deviceId,
    online,
    agentType: client?.agentType || null,
    name: client?.name || null,
    os: client?.os || null,
    ip: client?.ip || null,
    connectedAt: client?.connectedAt || null,
    lastSeenAt: client?.lastSeenAt || now,
    timestamp: now,
  });
  for (const peer of connectedClients.values()) {
    if (peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(msg);
    }
  }
}

function endSessionById(sessionId: string, reason: string, finalStatus = 'completed'): void {
  const session = activeSessions.get(sessionId);
  if (!session) return;
  activeSessions.delete(sessionId);
  updateSessionStatus(sessionId, { status: finalStatus, ended_at: Date.now(), notes: reason });

  const source = connectedClients.get(session.sourceId);
  const target = connectedClients.get(session.targetId);
  if (source) {
    sendJson(source.ws, { type: 'session:ended', sessionId, reason, status: finalStatus });
  }
  if (target) {
    sendJson(target.ws, { type: 'session:ended', sessionId, reason, status: finalStatus });
  }
  writeAuditLog({
    device_id: session.targetId,
    actor_device_id: session.sourceId,
    event_type: 'session_ended',
    severity: 'info',
    details: `Sesión ${sessionId} finalizada (${finalStatus}): ${reason}`,
  });
}

function getBearerToken(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const token = getBearerToken(req);
  const verified = verifyAdminToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Autenticación de administrador requerida' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const ice = getIceConfig();
    res.json({
      status: 'ok',
      sqliteReady: true,
      wsReady: true,
      onlineDevices: connectedClients.size,
      activeSessions: activeSessions.size,
      stunCount: ice.stunServers.length,
      turnConfigured: Boolean(ice.turnUrl),
      uptimeSec: Math.round(process.uptime()),
      timestamp: Date.now(),
    });
  });

  app.get('/api/devices', (_req, res) => {
    const devices = listDevices().map((d) => {
      const live = connectedClients.get(d.id);
      return {
        ...d,
        online: Boolean(live),
        connected_at: live?.connectedAt || null,
        last_seen_at: live?.lastSeenAt || d.last_seen_at,
        ip: live?.ip || d.ip,
        agent_type: live?.agentType || d.agent_type,
        capabilities: live?.capabilities || [],
      };
    });
    res.json({ devices, onlineIds: [...connectedClients.keys()] });
  });

  app.post('/api/devices', (req, res) => {
    const { id, name, hostname, os, arch, ip, owner_user, group_name, description, favorite, agent_type } = req.body || {};
    if (typeof id !== 'string' || !/^[A-Za-z0-9-]{6,32}$/.test(id.trim())) {
      res.status(400).json({ error: 'ID de RemoteDesk inválido (debe tener entre 6 y 32 caracteres alfanuméricos o guiones).' });
      return;
    }
    const cleanId = id.trim();
    const device = upsertDevice({
      id: cleanId,
      name: typeof name === 'string' ? name.trim().slice(0, 80) : undefined,
      hostname: typeof hostname === 'string' ? hostname.trim().slice(0, 80) : undefined,
      os: typeof os === 'string' ? os.trim().slice(0, 80) : undefined,
      arch: typeof arch === 'string' ? arch.trim().slice(0, 32) : undefined,
      ip: typeof ip === 'string' ? ip.trim().slice(0, 64) : undefined,
      owner_user: typeof owner_user === 'string' ? owner_user.trim().slice(0, 80) : undefined,
      group_name: typeof group_name === 'string' ? group_name.trim().slice(0, 40) : undefined,
      description: typeof description === 'string' ? description.trim().slice(0, 240) : undefined,
      favorite: typeof favorite === 'boolean' ? favorite : undefined,
      agent_type: typeof agent_type === 'string' ? agent_type.trim().slice(0, 32) : undefined,
    });
    res.json({
      device: {
        ...device,
        online: connectedClients.has(device.id),
      },
    });
  });

  app.delete('/api/devices/:id', (req, res) => {
    const id = req.params.id;
    const deleted = deleteDevice(id);
    if (!deleted) {
      res.status(404).json({ error: 'Equipo no encontrado' });
      return;
    }
    writeAuditLog({
      device_id: id,
      event_type: 'device_removed',
      severity: 'info',
      details: `Equipo ${id} eliminado de la libreta`,
    });
    res.json({ deleted: true });
  });

  app.post('/api/devices/:id/unattended-password', (req, res) => {
    const id = req.params.id;
    const { password } = req.body || {};
    if (password !== null && password !== '' && (typeof password !== 'string' || password.length < 6)) {
      res.status(400).json({ error: 'La contraseña de acceso desatendido debe tener al menos 6 caracteres.' });
      return;
    }
    if (!getDeviceById(id)) {
      upsertDevice({ id, name: `Equipo ${id}` });
    }
    const ok = setDeviceUnattendedPassword(id, password || null);
    writeAuditLog({
      device_id: id,
      event_type: password ? 'unattended_password_set' : 'unattended_password_cleared',
      severity: 'info',
      details: password ? `Contraseña desatendida actualizada para ${id}` : `Contraseña desatendida eliminada para ${id}`,
    });
    res.json({ ok, has_unattended_password: Boolean(password) });
  });

  app.post('/api/devices/:id/permissions', (req, res) => {
    const id = req.params.id;
    const { permissions } = req.body || {};
    if (!getDeviceById(id)) {
      upsertDevice({ id, name: `Equipo ${id}` });
    }
    const updated = upsertDevice({ id, permissions: sanitizePermissions(permissions) });
    writeAuditLog({
      device_id: id,
      event_type: 'permissions_updated',
      severity: 'info',
      details: `Permisos predeterminados actualizados para ${id}`,
    });
    res.json({ device: updated });
  });

  app.post('/api/devices/:id/peers', (req, res) => {
    const id = req.params.id;
    const { peerId, action } = req.body || {};
    if (typeof peerId !== 'string' || !peerId.trim()) {
      res.status(400).json({ error: 'peerId requerido' });
      return;
    }
    let updated = null;
    if (action === 'authorize') updated = addAuthorizedPeer(id, peerId.trim());
    else if (action === 'revoke') updated = revokeAuthorizedPeer(id, peerId.trim());
    else if (action === 'block') updated = blockPeer(id, peerId.trim());
    else if (action === 'unblock') updated = unblockPeer(id, peerId.trim());
    else {
      res.status(400).json({ error: 'Acción inválida' });
      return;
    }
    if (!updated) {
      res.status(404).json({ error: 'Equipo no encontrado' });
      return;
    }
    writeAuditLog({
      device_id: id,
      actor_device_id: peerId.trim(),
      event_type: `peer_${action}`,
      severity: action === 'block' ? 'warn' : 'info',
      details: `Dispositivo ${peerId.trim()} -> ${action} en ${id}`,
    });
    res.json({ device: updated });
  });

  app.get('/api/sessions', (_req, res) => {
    res.json({
      sessions: listSessions(250),
      activeSessions: [...activeSessions.values()],
    });
  });

  app.post('/api/sessions/:id/terminate', (req, res) => {
    const sessionId = req.params.id;
    if (!activeSessions.has(sessionId)) {
      res.status(404).json({ error: 'Sesión activa no encontrada' });
      return;
    }
    endSessionById(sessionId, 'Cierre inmediato solicitado', 'completed');
    res.json({ terminated: true });
  });

  app.get('/api/transfers', (_req, res) => {
    res.json({ transfers: listFileTransfers(250) });
  });

  app.post('/api/transfers', (req, res) => {
    const { id, session_id, source_device_id, target_device_id, filename, size_bytes, direction, status } = req.body || {};
    if (!id || !filename || !source_device_id || !target_device_id) {
      res.status(400).json({ error: 'Datos de transferencia incompletos' });
      return;
    }
    recordFileTransfer({
      id: String(id),
      session_id: String(session_id || ''),
      source_device_id: String(source_device_id),
      target_device_id: String(target_device_id),
      filename: String(filename).slice(0, 255),
      size_bytes: Math.max(0, Number(size_bytes) || 0),
      direction: direction === 'download' ? 'download' : 'upload',
      status: String(status || 'completed'),
    });
    res.json({ recorded: true });
  });

  app.get('/api/audit', (_req, res) => {
    res.json({ logs: listAuditLogs(250) });
  });

  app.get('/api/config/ice', (req, res) => {
    const cfg = getIceConfig();
    const isAdmin = Boolean(verifyAdminToken(getBearerToken(req)));
    res.json({
      stunServers: cfg.stunServers,
      turnUrl: cfg.turnUrl,
      turnUsername: cfg.turnUsername,
      turnCredential: isAdmin ? cfg.turnCredential : cfg.turnCredential ? '••••••••' : '',
      hasTurnCredential: Boolean(cfg.turnCredential),
    });
  });

  app.put('/api/config/ice', (req, res) => {
    const current = getIceConfig();
    const { stunServers, turnUrl, turnUsername, turnCredential } = req.body || {};
    const updated = setIceConfig({
      stunServers: Array.isArray(stunServers) ? stunServers.map((s) => String(s).trim()).filter(Boolean) : current.stunServers,
      turnUrl: typeof turnUrl === 'string' ? turnUrl.trim() : current.turnUrl,
      turnUsername: typeof turnUsername === 'string' ? turnUsername.trim() : current.turnUsername,
      turnCredential:
        typeof turnCredential === 'string' && turnCredential !== '••••••••'
          ? turnCredential.trim()
          : current.turnCredential,
    });
    writeAuditLog({
      event_type: 'ice_config_updated',
      severity: 'info',
      details: `Configuración STUN/TURN actualizada (${updated.stunServers.length} STUN, TURN: ${updated.turnUrl ? 'sí' : 'no'})`,
    });
    res.json({
      stunServers: updated.stunServers,
      turnUrl: updated.turnUrl,
      turnUsername: updated.turnUsername,
      hasTurnCredential: Boolean(updated.turnCredential),
    });
  });

  app.get('/api/admin/status', (req, res) => {
    const verified = Boolean(verifyAdminToken(getBearerToken(req)));
    res.json({
      configured: isAdminConfigured(),
      hasEnvPasscode: hasEnvAdminPasscode(),
      authenticated: verified,
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    if (isAdminConfigured()) {
      res.status(409).json({ error: 'La contraseña de administración ya fue configurada.' });
      return;
    }
    const { passcode } = req.body || {};
    if (typeof passcode !== 'string' || passcode.trim().length < 6) {
      res.status(400).json({ error: 'Elegí una contraseña de administrador de al menos 6 caracteres.' });
      return;
    }
    const claimed = claimInitialAdminPasscode(passcode.trim());
    if (!claimed) {
      res.status(409).json({ error: 'Ya existe una contraseña configurada.' });
      return;
    }
    const now = Date.now();
    const token = signAdminToken({ role: 'admin', iat: now, exp: now + 8 * 60 * 60 * 1000 });
    writeAuditLog({
      event_type: 'admin_claimed',
      severity: 'info',
      details: 'Contraseña inicial del panel de administración configurada',
    });
    res.json({ token, authenticated: true });
  });

  app.post('/api/admin/login', (req, res) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(`admin:${ip}`);
    if (!rate.allowed) {
      res.status(429).json({ error: `Demasiados intentos fallidos. Esperá ${rate.retryAfterSec}s.` });
      return;
    }
    const { passcode } = req.body || {};
    if (typeof passcode !== 'string' || !verifyAdminPasscode(passcode)) {
      const fail = recordFailedAttempt(`admin:${ip}`);
      writeAuditLog({
        event_type: 'admin_login_failed',
        severity: fail.locked ? 'critical' : 'warn',
        details: `Intento fallido de acceso administrativo desde ${ip}`,
      });
      res.status(401).json({ error: 'Contraseña de administrador incorrecta.' });
      return;
    }
    clearFailedAttempts(`admin:${ip}`);
    const now = Date.now();
    const token = signAdminToken({ role: 'admin', iat: now, exp: now + 8 * 60 * 60 * 1000 });
    writeAuditLog({
      event_type: 'admin_login_success',
      severity: 'info',
      details: `Inicio de sesión administrativo autorizado desde ${ip}`,
    });
    res.json({ token, authenticated: true });
  });

  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const devices = listDevices().map((d) => ({
      ...d,
      online: connectedClients.has(d.id),
      ip: connectedClients.get(d.id)?.ip || d.ip,
      agent_type: connectedClients.get(d.id)?.agentType || d.agent_type,
    }));
    const ice = getIceConfig();
    res.json({
      devices,
      activeSessions: [...activeSessions.values()],
      recentSessions: listSessions(100),
      auditLogs: listAuditLogs(150),
      iceConfig: {
        stunServers: ice.stunServers,
        turnUrl: ice.turnUrl,
        turnUsername: ice.turnUsername,
        hasTurnCredential: Boolean(ice.turnCredential),
      },
      services: {
        signalingWs: 'operational',
        sqliteDb: 'operational',
        onlineCount: connectedClients.size,
        activeSessionCount: activeSessions.size,
        uptimeSec: Math.round(process.uptime()),
      },
    });
  });

  app.get('/api/agent/download', async (req, res) => {
    try {
      const agentDir = path.resolve(process.cwd(), 'native-agent');
      if (!fs.existsSync(agentDir)) {
        res.status(404).json({ error: 'Paquete de agente nativo no encontrado.' });
        return;
      }
      const zip = new JSZip();
      const files = fs.readdirSync(agentDir);
      for (const file of files) {
        const fullPath = path.join(agentDir, file);
        if (fs.statSync(fullPath).isFile()) {
          zip.file(`RemoteDesk-Agent/${file}`, fs.readFileSync(fullPath));
        }
      }
      const proto = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https' ? 'wss' : 'ws';
      const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
      const wsUrl = `${proto}://${host}/ws`;
      zip.file(
        'RemoteDesk-Agent/config.json',
        JSON.stringify(
          {
            serverUrl: wsUrl,
            frameRate: 12,
            jpegQuality: 65,
            autoStart: false,
          },
          null,
          2
        )
      );

      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="RemoteDesk-Windows-Agent.zip"');
      res.send(buffer);
    } catch (err) {
      console.error('Error building agent zip:', err);
      res.status(500).json({ error: 'No se pudo empaquetar el agente.' });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws, req) => {
    const clientIp = getClientIp(req);
    const serverConnectionId = `srv_${crypto.randomUUID().slice(0, 12)}`;
    let registeredId: string | null = null;

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }
      const now = Date.now();
      const type = String(msg.type || '');

      if (registeredId) {
        const active = connectedClients.get(registeredId);
        if (active && active.connectionId === serverConnectionId) {
          active.lastSeenAt = now;
        }
      }

      if (type === 'ping') {
        sendJson(ws, {
          type: 'pong',
          connectionId: msg.connectionId || serverConnectionId,
          timestamp: now,
          clientTimestamp: msg.timestamp,
        });
        return;
      }

      if (type === 'register') {
        const deviceId = String(msg.deviceId || '').trim();
        if (!/^[A-Za-z0-9-]{6,32}$/.test(deviceId)) {
          sendJson(ws, { type: 'error', message: 'Identificador de dispositivo inválido.' });
          return;
        }
        const info = (msg.deviceInfo || {}) as Record<string, unknown>;
        const agentType = info.agentType === 'windows-native' ? 'windows-native' : 'browser';
        const name = String(info.name || `Equipo ${deviceId}`).slice(0, 80);
        const os = String(info.os || 'Desconocido').slice(0, 80);
        const hostname = String(info.hostname || '').slice(0, 80);
        const arch = String(info.arch || '').slice(0, 32);
        const ownerUser = String(info.ownerUser || '').slice(0, 80);
        const capabilities = Array.isArray(info.capabilities) ? info.capabilities.map(String) : [];

        const existingConn = connectedClients.get(deviceId);
        const wasAlreadyOnline = Boolean(existingConn);
        const isDifferentSocket = Boolean(existingConn && existingConn.connectionId !== serverConnectionId);

        if (isDifferentSocket && existingConn) {
          existingConn.replaced = true;
          try {
            existingConn.ws.close(4000, 'Replaced by new connection');
          } catch {
            // ignore
          }
        }

        registeredId = deviceId;
        const connectedAt =
          existingConn && existingConn.connectionId === serverConnectionId
            ? existingConn.connectedAt
            : now;

        connectedClients.set(deviceId, {
          connectionId: serverConnectionId,
          ws,
          deviceId,
          ip: clientIp,
          name,
          os,
          agentType,
          capabilities,
          connectedAt,
          lastSeenAt: now,
          replaced: false,
        });

        const persisted = upsertDevice({
          id: deviceId,
          name,
          hostname,
          os,
          arch,
          ip: clientIp,
          owner_user: ownerUser,
          agent_type: agentType,
          last_seen_at: now,
        });

        sendJson(ws, {
          type: 'registered',
          connectionId: msg.connectionId || serverConnectionId,
          serverTime: now,
          device: { ...persisted, online: true, connected_at: connectedAt, capabilities },
          onlineDevices: [...connectedClients.values()].map((c) => ({
            deviceId: c.deviceId,
            name: c.name,
            os: c.os,
            ip: c.ip,
            agentType: c.agentType,
            connectedAt: c.connectedAt,
            lastSeenAt: c.lastSeenAt,
            capabilities: c.capabilities,
          })),
        });

        if (!wasAlreadyOnline || existingConn?.name !== name) {
          broadcastPresence(deviceId, true);
        }
        return;
      }

      if (!registeredId) {
        sendJson(ws, { type: 'error', message: 'Dispositivo no registrado en el servidor de señalización.' });
        return;
      }

      if (type === 'invite:create') {
        const token = crypto.randomBytes(12).toString('hex');
        const expiresAt = Date.now() + 15 * 60 * 1000;
        inviteTokens.set(token, { token, hostDeviceId: registeredId, expiresAt });
        sendJson(ws, { type: 'invite:created', token, expiresAt, hostDeviceId: registeredId });
        return;
      }

      if (type === 'session:request') {
        const targetId = String(msg.targetId || '').trim();
        if (!targetId || targetId === registeredId) {
          sendJson(ws, { type: 'session:error', message: 'Indicá un ID de destino válido y distinto al tuyo.' });
          return;
        }
        const targetClient = connectedClients.get(targetId);
        if (!targetClient) {
          sendJson(ws, {
            type: 'session:error',
            targetId,
            message: `El equipo ${targetId} está desconectado o no tiene RemoteDesk abierto.`,
          });
          return;
        }

        const targetRow = getDeviceById(targetId);
        const blockedPeers: string[] = targetRow ? JSON.parse(targetRow.blocked_peers_json || '[]') : [];
        if (blockedPeers.includes(registeredId)) {
          writeAuditLog({
            device_id: targetId,
            actor_device_id: registeredId,
            event_type: 'connection_blocked',
            severity: 'critical',
            details: `Intento de conexión bloqueado desde dispositivo revocado/bloqueado ${registeredId}`,
          });
          sendJson(ws, {
            type: 'session:error',
            targetId,
            message: 'Conexión rechazada por la lista de bloqueo del equipo remoto.',
          });
          return;
        }

        const requestedPerms = sanitizePermissions(msg.requestedPermissions as Partial<DevicePermissions>);
        const targetDefaultPerms = targetRow
          ? sanitizePermissions(JSON.parse(targetRow.permissions_json || '{}'))
          : sanitizePermissions();
        const effectivePerms: DevicePermissions = {
          screen: requestedPerms.screen && targetDefaultPerms.screen,
          mouse: requestedPerms.mouse && targetDefaultPerms.mouse,
          keyboard: requestedPerms.keyboard && targetDefaultPerms.keyboard,
          files: requestedPerms.files && targetDefaultPerms.files,
          clipboard: requestedPerms.clipboard && targetDefaultPerms.clipboard,
        };

        const unattendedPassword = typeof msg.unattendedPassword === 'string' ? msg.unattendedPassword : '';
        const inviteToken = typeof msg.inviteToken === 'string' ? msg.inviteToken : '';
        const initiatorUser = String(msg.initiatorUser || connectedClients.get(registeredId)?.name || registeredId).slice(0, 80);

        let authMethod: 'interactive' | 'unattended' | 'invite' = 'interactive';
        let autoApproved = false;

        if (inviteToken) {
          const invite = inviteTokens.get(inviteToken);
          if (invite && invite.hostDeviceId === targetId && invite.expiresAt > Date.now()) {
            inviteTokens.delete(inviteToken);
            authMethod = 'invite';
            autoApproved = true;
          } else {
            sendJson(ws, { type: 'session:error', message: 'El enlace de invitación expiró o no es válido.' });
            return;
          }
        } else if (unattendedPassword) {
          const rlKey = `unattended:${registeredId}:${targetId}`;
          const rate = checkRateLimit(rlKey);
          if (!rate.allowed) {
            writeAuditLog({
              device_id: targetId,
              actor_device_id: registeredId,
              event_type: 'brute_force_blocked',
              severity: 'critical',
              details: `Bloqueo temporal por múltiples contraseñas desatendidas fallidas desde ${registeredId}`,
            });
            sendJson(ws, {
              type: 'session:error',
              message: `Bloqueado temporalmente por seguridad. Reintentá en ${rate.retryAfterSec}s.`,
            });
            return;
          }
          if (verifyDeviceUnattendedPassword(targetId, unattendedPassword)) {
            clearFailedAttempts(rlKey);
            authMethod = 'unattended';
            autoApproved = true;
          } else {
            const fail = recordFailedAttempt(rlKey);
            writeAuditLog({
              device_id: targetId,
              actor_device_id: registeredId,
              event_type: 'unattended_auth_failed',
              severity: fail.locked ? 'critical' : 'warn',
              details: `Contraseña desatendida incorrecta desde ${registeredId} (intento ${fail.attempts})`,
            });
            sendJson(ws, { type: 'session:error', message: 'Contraseña de acceso desatendido incorrecta.' });
            return;
          }
        }

        const sessionId = `ses_${crypto.randomUUID().slice(0, 12)}`;
        const session: ActiveSession = {
          id: sessionId,
          sourceId: registeredId,
          targetId,
          status: autoApproved ? 'active' : 'pending',
          permissions: effectivePerms,
          authMethod,
          startedAt: Date.now(),
        };
        activeSessions.set(sessionId, session);
        createSessionRecord({
          id: sessionId,
          source_device_id: registeredId,
          target_device_id: targetId,
          initiator_user: initiatorUser,
          connection_type: targetClient.agentType === 'windows-native' ? 'agent-ws' : 'webrtc-p2p',
          auth_method: authMethod,
          status: autoApproved ? 'active' : 'pending',
        });

        const sourceClient = connectedClients.get(registeredId)!;

        if (autoApproved) {
          writeAuditLog({
            device_id: targetId,
            actor_device_id: registeredId,
            event_type: 'session_authorized',
            severity: 'info',
            details: `Sesión ${sessionId} autorizada (${authMethod}) entre ${registeredId} y ${targetId}`,
          });
          sendJson(sourceClient.ws, {
            type: 'session:accepted',
            sessionId,
            targetId,
            targetName: targetClient.name,
            targetAgentType: targetClient.agentType,
            targetCapabilities: targetClient.capabilities,
            permissions: effectivePerms,
            authMethod,
          });
          sendJson(targetClient.ws, {
            type: 'session:started-host',
            sessionId,
            sourceId: registeredId,
            sourceName: sourceClient.name,
            sourceIp: sourceClient.ip,
            permissions: effectivePerms,
            authMethod,
          });
        } else {
          sendJson(sourceClient.ws, {
            type: 'session:pending',
            sessionId,
            targetId,
            targetName: targetClient.name,
          });
          sendJson(targetClient.ws, {
            type: 'session:incoming',
            sessionId,
            sourceId: registeredId,
            sourceName: sourceClient.name,
            sourceOs: sourceClient.os,
            sourceIp: sourceClient.ip,
            requestedPermissions: effectivePerms,
          });
        }
        return;
      }

      if (type === 'session:respond') {
        const sessionId = String(msg.sessionId || '');
        const session = activeSessions.get(sessionId);
        if (!session || session.targetId !== registeredId) return;

        const accept = Boolean(msg.accept);
        const sourceClient = connectedClients.get(session.sourceId);
        const targetClient = connectedClients.get(session.targetId);

        if (!accept) {
          if (msg.blockPeer) {
            blockPeer(session.targetId, session.sourceId);
            writeAuditLog({
              device_id: session.targetId,
              actor_device_id: session.sourceId,
              event_type: 'peer_blocked',
              severity: 'warn',
              details: `Dispositivo ${session.sourceId} bloqueado por el usuario en ${session.targetId}`,
            });
          } else {
            writeAuditLog({
              device_id: session.targetId,
              actor_device_id: session.sourceId,
              event_type: 'session_rejected',
              severity: 'info',
              details: `Solicitud de sesión ${sessionId} rechazada por ${session.targetId}`,
            });
          }
          activeSessions.delete(sessionId);
          updateSessionStatus(sessionId, { status: msg.blockPeer ? 'blocked' : 'rejected', ended_at: Date.now() });
          if (sourceClient) {
            sendJson(sourceClient.ws, {
              type: 'session:rejected',
              sessionId,
              reason: msg.blockPeer ? 'El dispositivo remoto bloqueó la solicitud.' : 'El usuario remoto rechazó la conexión.',
            });
          }
          return;
        }

        const grantedPerms = sanitizePermissions(msg.grantedPermissions as Partial<DevicePermissions>);
        session.status = 'active';
        session.permissions = grantedPerms;
        updateSessionStatus(sessionId, { status: 'active' });

        if (msg.rememberPeer) {
          addAuthorizedPeer(session.targetId, session.sourceId);
        }
        writeAuditLog({
          device_id: session.targetId,
          actor_device_id: session.sourceId,
          event_type: 'session_authorized',
          severity: 'info',
          details: `Sesión ${sessionId} aceptada explícitamente por ${session.targetId}`,
        });

        if (sourceClient) {
          sendJson(sourceClient.ws, {
            type: 'session:accepted',
            sessionId,
            targetId: session.targetId,
            targetName: targetClient?.name || session.targetId,
            targetAgentType: targetClient?.agentType || 'browser',
            targetCapabilities: targetClient?.capabilities || [],
            permissions: grantedPerms,
            authMethod: 'interactive',
          });
        }
        if (targetClient) {
          sendJson(targetClient.ws, {
            type: 'session:started-host',
            sessionId,
            sourceId: session.sourceId,
            sourceName: sourceClient?.name || session.sourceId,
            sourceIp: sourceClient?.ip || '',
            permissions: grantedPerms,
            authMethod: 'interactive',
          });
        }
        return;
      }

      if (type === 'session:end') {
        const sessionId = String(msg.sessionId || '');
        const session = activeSessions.get(sessionId);
        if (!session) return;
        if (session.sourceId !== registeredId && session.targetId !== registeredId) return;
        endSessionById(sessionId, String(msg.reason || 'Sesión finalizada por el usuario'), 'completed');
        return;
      }

      if (type === 'session:update-permissions') {
        const sessionId = String(msg.sessionId || '');
        const session = activeSessions.get(sessionId);
        if (!session || session.targetId !== registeredId) return;
        session.permissions = sanitizePermissions(msg.permissions as Partial<DevicePermissions>);
        const sourceClient = connectedClients.get(session.sourceId);
        if (sourceClient) {
          sendJson(sourceClient.ws, {
            type: 'session:permissions-updated',
            sessionId,
            permissions: session.permissions,
          });
        }
        return;
      }

      const relayTypes = new Set([
        'rtc:offer',
        'rtc:answer',
        'rtc:ice-candidate',
        'rtc:connection-type',
        'agent:frame',
        'agent:input',
        'agent:sysinfo-req',
        'agent:sysinfo-res',
        'agent:fs-list-req',
        'agent:fs-list-res',
        'agent:file-pull-req',
        'agent:file-push-chunk',
        'agent:file-pull-chunk',
        'agent:quality',
        'agent:monitor-select',
        'session:chat',
        'session:clipboard',
        'session:file-meta',
        'session:file-chunk',
        'session:file-ack',
        'session:file-cancel',
        'session:pointer',
      ]);

      if (relayTypes.has(type)) {
        const sessionId = String(msg.sessionId || '');
        const session = activeSessions.get(sessionId);
        if (!session || session.status !== 'active') return;
        if (registeredId !== session.sourceId && registeredId !== session.targetId) return;

        if (type === 'agent:input' && !session.permissions.mouse && !session.permissions.keyboard) {
          return;
        }
        if (
          (type === 'session:file-meta' ||
            type === 'session:file-chunk' ||
            type === 'agent:fs-list-req' ||
            type === 'agent:file-pull-req' ||
            type === 'agent:file-push-chunk') &&
          !session.permissions.files
        ) {
          return;
        }
        if (type === 'session:clipboard' && !session.permissions.clipboard) {
          return;
        }
        if (type === 'rtc:connection-type' && typeof msg.connectionType === 'string') {
          updateSessionStatus(sessionId, { connection_type: msg.connectionType });
        }

        const recipientId = registeredId === session.sourceId ? session.targetId : session.sourceId;
        const recipient = connectedClients.get(recipientId);
        if (recipient) {
          sendJson(recipient.ws, {
            ...msg,
            fromDeviceId: registeredId,
          });
        }
      }
    });

    ws.on('close', () => {
      if (!registeredId) return;
      const current = connectedClients.get(registeredId);
      // Only remove and broadcast OFFLINE if this socket is STILL the active connection for this device
      if (current && current.connectionId === serverConnectionId && !current.replaced) {
        const lastSeen = current.lastSeenAt || Date.now();
        connectedClients.delete(registeredId);
        upsertDevice({ id: registeredId, last_seen_at: lastSeen });
        broadcastPresence(registeredId, false);

        for (const [sid, session] of activeSessions.entries()) {
          if (session.sourceId === registeredId || session.targetId === registeredId) {
            endSessionById(sid, `El equipo ${registeredId} se desconectó`, 'interrupted');
          }
        }
      }
    });
  });

  // Clean up genuinely silent/abandoned connections (> 45s without valid communication)
  setInterval(() => {
    const now = Date.now();
    for (const [id, client] of connectedClients.entries()) {
      if (now - client.lastSeenAt > HEARTBEAT_TIMEOUT_MS) {
        client.replaced = false;
        connectedClients.delete(id);
        upsertDevice({ id, last_seen_at: client.lastSeenAt });
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        broadcastPresence(id, false);
        for (const [sid, session] of activeSessions.entries()) {
          if (session.sourceId === id || session.targetId === id) {
            endSessionById(sid, `Tiempo de espera agotado para ${id}`, 'interrupted');
          }
        }
      }
    }
  }, HEARTBEAT_SWEEP_MS);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RemoteDesk server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RemoteDesk server:', err);
  process.exit(1);
});
