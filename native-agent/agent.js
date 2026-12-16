import { exec, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DEVICE_PATH = path.join(__dirname, 'device.json');

function loadJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch {
    // ignore parse error
  }
  return fallback;
}

function generateDeviceId() {
  const digits = crypto.randomInt(100000000, 999999999).toString();
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}`;
}

const config = loadJson(CONFIG_PATH, {
  serverUrl: process.env.REMOTEDESK_SERVER || 'ws://localhost:3000/ws',
  frameRate: 12,
  jpegQuality: 65,
  autoStart: false,
});

let deviceMeta = loadJson(DEVICE_PATH, null);
if (!deviceMeta || !deviceMeta.id) {
  deviceMeta = {
    id: generateDeviceId(),
    name: os.hostname(),
    createdAt: Date.now(),
  };
  fs.writeFileSync(DEVICE_PATH, JSON.stringify(deviceMeta, null, 2));
}

const isWindows = process.platform === 'win32';
let bridge = null;
let bridgeReady = false;
const pendingBridgeFrames = [];
let monitorsCache = [];

function startWin32Bridge() {
  if (!isWindows) {
    console.log('[RemoteDesk Agent] Modo no-Windows detectado: captura e inyección nativa Win32 deshabilitada en este SO.');
    return;
  }
  const psScript = path.join(__dirname, 'win32-bridge.ps1');
  bridge = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript],
    { stdio: ['pipe', 'pipe', 'pipe'] }
  );

  const rl = readline.createInterface({ input: bridge.stdout });
  rl.on('line', (line) => {
    try {
      const res = JSON.parse(line);
      if (res.type === 'ready') {
        bridgeReady = true;
        monitorsCache = res.monitors || [];
        console.log(`[RemoteDesk Agent] Win32 Bridge listo (${monitorsCache.length} monitor/es detectados).`);
      } else if (res.type === 'frame' && pendingBridgeFrames.length > 0) {
        const resolve = pendingBridgeFrames.shift();
        resolve(res);
      } else if (res.type === 'monitors') {
        monitorsCache = res.monitors || [];
      }
    } catch {
      // ignore non-JSON lines
    }
  });

  bridge.stderr.on('data', (d) => {
    console.error('[Win32 Bridge stderr]', d.toString().trim());
  });

  bridge.on('exit', (code) => {
    bridgeReady = false;
    console.warn(`[Win32 Bridge] Finalizó con código ${code}.`);
  });
}

function sendBridgeCommand(cmd) {
  if (!bridge || !bridgeReady || bridge.killed) return false;
  try {
    bridge.stdin.write(JSON.stringify(cmd) + '\n');
    return true;
  } catch {
    return false;
  }
}

function captureFrame(monitorIndex = 0, quality = 65) {
  return new Promise((resolve) => {
    if (!sendBridgeCommand({ cmd: 'capture', monitorIndex, quality })) {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => {
      resolve(null);
    }, 1500);
    pendingBridgeFrames.push((res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

function getLocalIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({ interface: name, address: net.address, mac: net.mac });
      }
    }
  }
  return ips;
}

function execAsync(command) {
  return new Promise((resolve) => {
    exec(command, { timeout: 4000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      resolve(err ? '' : stdout.trim());
    });
  });
}

async function collectSystemInfo() {
  const cpus = os.cpus();
  const totalMemMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeMemMb = Math.round(os.freemem() / (1024 * 1024));
  let disks = [];
  let processes = [];

  if (isWindows) {
    const diskRaw = await execAsync(
      'powershell -NoProfile -Command "Get-PSDrive -PSProvider FileSystem | Select-Object Name,Used,Free | ConvertTo-Json -Compress"'
    );
    try {
      const parsed = JSON.parse(diskRaw);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      disks = arr.filter(Boolean).map((d) => ({
        drive: `${d.Name}:`,
        usedGb: Number(((d.Used || 0) / 1073741824).toFixed(1)),
        freeGb: Number(((d.Free || 0) / 1073741824).toFixed(1)),
      }));
    } catch {
      disks = [];
    }

    const procRaw = await execAsync('tasklist /FO CSV /NH');
    processes = procRaw
      .split(/\r?\n/)
      .slice(0, 35)
      .map((line) => {
        const cols = line.split('","').map((c) => c.replace(/^"|"$/g, ''));
        return cols.length >= 5
          ? { name: cols[0], pid: Number(cols[1]), session: cols[2], mem: cols[4] }
          : null;
      })
      .filter(Boolean);
  } else {
    const procRaw = await execAsync('ps -eo pid,comm,%mem --sort=-%mem | head -n 25');
    processes = procRaw
      .split(/\r?\n/)
      .slice(1)
      .map((line) => {
        const parts = line.trim().split(/\s+/);
        return parts.length >= 3
          ? { pid: Number(parts[0]), name: parts[1], mem: `${parts[2]}%`, session: 'User' }
          : null;
      })
      .filter(Boolean);
  }

  return {
    hostname: os.hostname(),
    os: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    user: os.userInfo().username,
    cpuModel: cpus[0]?.model || 'Desconocido',
    cpuCores: cpus.length,
    totalMemMb,
    freeMemMb,
    uptimeSec: Math.round(os.uptime()),
    network: getLocalIps(),
    monitors: monitorsCache,
    disks,
    processes,
  };
}

function listDirectorySafe(requestedPath) {
  const defaultRoot = os.homedir();
  const target = requestedPath ? path.resolve(requestedPath) : defaultRoot;
  const entries = fs.readdirSync(target, { withFileTypes: true });
  const items = [];
  for (const entry of entries) {
    try {
      const full = path.join(target, entry.name);
      const stat = fs.statSync(full);
      items.push({
        name: entry.name,
        path: full,
        isDirectory: entry.isDirectory(),
        size: entry.isDirectory() ? 0 : stat.size,
        modifiedAt: stat.mtimeMs,
      });
    } catch {
      // skip inaccessible system entries
    }
  }
  items.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));
  return {
    currentPath: target,
    parentPath: path.dirname(target),
    items: items.slice(0, 300),
  };
}

const PING_INTERVAL_MS = Math.max(
  5000,
  Number(config.pingIntervalMs || process.env.REMOTEDESK_PING_INTERVAL_MS) || 15000
);
const HEARTBEAT_TIMEOUT_MS = Math.max(
  15000,
  Number(config.heartbeatTimeoutMs || process.env.REMOTEDESK_HEARTBEAT_TIMEOUT_MS) || 45000
);
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 16000, 30000];

let ws = null;
let activeConnectionId = null;
let agentState = 'OFFLINE';
let reconnectAttempt = 0;
let reconnectTimer = null;
let pingTimer = null;
let watchdogTimer = null;
let lastPongAt = 0;
let connectedSince = 0;
let shuttingDown = false;
const activeStreams = new Map();
const activeUploads = new Map();

function setAgentState(nextState, detail) {
  if (agentState !== nextState || detail) {
    agentState = nextState;
    console.log(`[RemoteDesk Agent] Estado -> ${nextState}${detail ? ` (${detail})` : ''}`);
  }
}

function clearHeartbeatTimers() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function stopAllStreams() {
  for (const sid of activeStreams.keys()) {
    stopSessionStream(sid);
  }
}

function sendHeartbeatPing(connId) {
  if (!ws || ws.readyState !== WebSocket.OPEN || activeConnectionId !== connId) return;
  ws.send(JSON.stringify({ type: 'ping', connectionId: connId, timestamp: Date.now() }));
}

function startHeartbeat(connId) {
  clearHeartbeatTimers();
  pingTimer = setInterval(() => {
    if (activeConnectionId !== connId) return;
    sendHeartbeatPing(connId);
  }, PING_INTERVAL_MS);

  watchdogTimer = setInterval(() => {
    if (activeConnectionId !== connId || agentState !== 'ONLINE') return;
    const elapsed = Date.now() - (lastPongAt || connectedSince || Date.now());
    if (elapsed >= HEARTBEAT_TIMEOUT_MS) {
      scheduleReconnect(`Sin PONG del servidor durante ${Math.round(elapsed / 1000)}s`);
    }
  }, 5000);
}

function scheduleReconnect(reason) {
  if (shuttingDown || reconnectTimer) return;

  const delayMs = RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
  reconnectAttempt += 1;

  clearHeartbeatTimers();
  activeConnectionId = null;
  stopAllStreams();
  if (ws) {
    const oldWs = ws;
    ws = null;
    try {
      oldWs.close(4002, 'Reconnecting');
    } catch {
      // ignore
    }
  }

  setAgentState('RECONNECTING', `${reason}; reintento #${reconnectAttempt} en ${Math.round(delayMs / 1000)}s`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!shuttingDown) {
      connectToSignaling('RECONNECTING');
    }
  }, delayMs);
}

function connectToSignaling(initialState = 'CONNECTING') {
  if (shuttingDown) return;
  clearReconnectTimer();
  clearHeartbeatTimers();

  const connId = `agent_${crypto.randomUUID().slice(0, 12)}`;
  activeConnectionId = connId;

  if (ws) {
    const oldWs = ws;
    ws = null;
    try {
      oldWs.close(4000, 'Superseded');
    } catch {
      // ignore
    }
  }

  setAgentState(initialState, `Conectando a ${config.serverUrl} (${deviceMeta.id})`);
  const socket = new WebSocket(config.serverUrl);
  ws = socket;

  socket.on('open', () => {
    if (activeConnectionId !== connId) return;
    socket.send(
      JSON.stringify({
        type: 'register',
        connectionId: connId,
        deviceId: deviceMeta.id,
        deviceInfo: {
          name: deviceMeta.name,
          hostname: os.hostname(),
          os: `${os.type()} ${os.release()}`,
          arch: os.arch(),
          ownerUser: os.userInfo().username,
          agentType: 'windows-native',
          capabilities: ['win32-input', 'win32-capture', 'fs-remote', 'sysinfo', 'multi-monitor'],
        },
      })
    );
  });

  socket.on('message', async (raw) => {
    if (activeConnectionId !== connId) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const now = Date.now();
    lastPongAt = now;

    if (msg.type === 'registered') {
      reconnectAttempt = 0;
      if (!connectedSince) connectedSince = now;
      setAgentState('ONLINE', `Registro confirmado · ID ${deviceMeta.id}`);
      startHeartbeat(connId);
      sendHeartbeatPing(connId);
      return;
    }

    if (msg.type === 'pong') {
      return;
    }

    if (msg.type === 'session:incoming') {
      console.log(`[RemoteDesk Agent] Solicitud de conexión entrante de ${msg.sourceName} (${msg.sourceId})`);
      let accepted = true;
      if (isWindows) {
        const promptCmd = `powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('El equipo ${msg.sourceName} (${msg.sourceId}) solicita conectarse a este escritorio.\\n\\n¿Autorizás la sesión remota?', 'RemoteDesk - Autorización requerida', 'YesNo', 'Question')"`;
        const answer = await execAsync(promptCmd);
        accepted = answer.trim().toLowerCase() === 'yes';
      }
      if (activeConnectionId !== connId || socket.readyState !== WebSocket.OPEN) return;
      socket.send(
        JSON.stringify({
          type: 'session:respond',
          sessionId: msg.sessionId,
          accept: accepted,
          grantedPermissions: msg.requestedPermissions,
          rememberPeer: false,
          blockPeer: false,
        })
      );
      if (accepted) {
        startSessionStream(msg.sessionId);
      }
    }

    if (msg.type === 'session:started-host') {
      startSessionStream(msg.sessionId);
    }

    if (msg.type === 'session:ended') {
      stopSessionStream(msg.sessionId);
    }

    if (msg.type === 'agent:quality') {
      const st = activeStreams.get(msg.sessionId);
      if (st) {
        if (typeof msg.fps === 'number') st.fps = Math.min(30, Math.max(2, msg.fps));
        if (typeof msg.quality === 'number') st.quality = Math.min(95, Math.max(25, msg.quality));
      }
    }

    if (msg.type === 'agent:monitor-select') {
      const st = activeStreams.get(msg.sessionId);
      if (st && typeof msg.monitorIndex === 'number') {
        st.monitorIndex = msg.monitorIndex;
      }
    }

    if (msg.type === 'agent:input') {
      sendBridgeCommand({
        cmd: 'input',
        event: msg.event,
        monitorIndex: activeStreams.get(msg.sessionId)?.monitorIndex || 0,
      });
    }

    if (msg.type === 'agent:sysinfo-req') {
      const info = await collectSystemInfo();
      if (activeConnectionId === connId && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'agent:sysinfo-res', sessionId: msg.sessionId, info }));
      }
    }

    if (msg.type === 'agent:fs-list-req') {
      try {
        const listing = listDirectorySafe(msg.path);
        socket.send(JSON.stringify({ type: 'agent:fs-list-res', sessionId: msg.sessionId, ...listing }));
      } catch (err) {
        socket.send(JSON.stringify({ type: 'agent:fs-list-res', sessionId: msg.sessionId, error: String(err.message) }));
      }
    }

    if (msg.type === 'agent:file-pull-req') {
      try {
        const filePath = path.resolve(msg.path);
        const stat = fs.statSync(filePath);
        const chunkSize = 65536;
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(chunkSize);
        let offset = Number(msg.offset || 0);
        while (offset < stat.size && activeConnectionId === connId && socket.readyState === WebSocket.OPEN) {
          const bytesRead = fs.readSync(fd, buf, 0, chunkSize, offset);
          if (bytesRead <= 0) break;
          socket.send(
            JSON.stringify({
              type: 'agent:file-pull-chunk',
              sessionId: msg.sessionId,
              transferId: msg.transferId,
              filename: path.basename(filePath),
              totalSize: stat.size,
              offset,
              data: buf.subarray(0, bytesRead).toString('base64'),
              eof: offset + bytesRead >= stat.size,
            })
          );
          offset += bytesRead;
        }
        fs.closeSync(fd);
      } catch (err) {
        console.error('[File pull error]', err);
      }
    }

    if (msg.type === 'agent:file-push-chunk') {
      try {
        const destDir = path.resolve(msg.targetDir || os.homedir());
        const safeName = path.basename(String(msg.filename || 'archivo.bin'));
        const destFile = path.join(destDir, safeName);
        if (!activeUploads.has(msg.transferId)) {
          const flags = msg.offset > 0 ? 'r+' : 'w';
          activeUploads.set(msg.transferId, fs.openSync(destFile, flags));
        }
        const fd = activeUploads.get(msg.transferId);
        const dataBuf = Buffer.from(String(msg.data || ''), 'base64');
        fs.writeSync(fd, dataBuf, 0, dataBuf.length, Number(msg.offset || 0));
        if (msg.eof) {
          fs.closeSync(fd);
          activeUploads.delete(msg.transferId);
        }
      } catch (err) {
        console.error('[File push error]', err);
      }
    }
  });

  socket.on('close', (code) => {
    if (activeConnectionId !== connId) return;
    clearHeartbeatTimers();
    ws = null;
    connectedSince = 0;
    stopAllStreams();
    if (shuttingDown || code === 1000) {
      setAgentState('OFFLINE', 'Desconectado');
      return;
    }
    scheduleReconnect(`Socket cerrado (código ${code})`);
  });

  socket.on('error', (err) => {
    if (activeConnectionId !== connId) return;
    setAgentState('ERROR', err.message);
  });
}

function startSessionStream(sessionId) {
  if (activeStreams.has(sessionId)) return;
  const state = {
    fps: config.frameRate || 12,
    quality: config.jpegQuality || 65,
    monitorIndex: 0,
    running: true,
  };
  activeStreams.set(sessionId, state);

  const loop = async () => {
    if (!state.running || !ws || ws.readyState !== WebSocket.OPEN) return;
    const frame = await captureFrame(state.monitorIndex, state.quality);
    if (frame && frame.image && state.running && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'agent:frame',
          sessionId,
          width: frame.width,
          height: frame.height,
          monitorIndex: state.monitorIndex,
          monitors: monitorsCache,
          image: frame.image,
          timestamp: Date.now(),
        })
      );
    }
    if (state.running) {
      setTimeout(loop, Math.round(1000 / state.fps));
    }
  };
  loop();
}

function stopSessionStream(sessionId) {
  const st = activeStreams.get(sessionId);
  if (st) {
    st.running = false;
    activeStreams.delete(sessionId);
  }
}

process.on('SIGINT', () => {
  shuttingDown = true;
  clearReconnectTimer();
  clearHeartbeatTimers();
  if (ws) {
    try {
      ws.close(1000, 'Agent shutdown');
    } catch {
      // ignore
    }
  }
  process.exit(0);
});

startWin32Bridge();
connectToSignaling('CONNECTING');
