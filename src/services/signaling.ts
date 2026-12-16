import { detectBrowserOs } from './deviceIdentity';
import type { ConnectionState, HeartbeatConfig, SignalingSnapshot } from '../types';

export type { ConnectionState, HeartbeatConfig, SignalingSnapshot };

type MessageHandler = (msg: Record<string, unknown>) => void;
type StatusHandler = (snapshot: SignalingSnapshot) => void;

const DEFAULT_HEARTBEAT: HeartbeatConfig = {
  pingIntervalMs: 15000,
  heartbeatTimeoutMs: 45000,
  reconnectDelaysMs: [1000, 2000, 4000, 8000, 16000, 30000],
};

function createConnectionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `conn_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `conn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export class SignalingClient {
  private ws: WebSocket | null = null;
  private activeConnectionId: string | null = null;
  private url = '';
  private deviceId = '';
  private deviceName = '';
  private config: HeartbeatConfig = { ...DEFAULT_HEARTBEAT };

  private state: ConnectionState = 'OFFLINE';
  private latencyMs: number | null = null;
  private connectedSince: number | null = null;
  private lastPongAt: number | null = null;
  private lastActivityAt: number | null = null;
  private reconnectAttempt = 0;
  private statusDetail = 'Sin iniciar';
  private errorMessage: string | null = null;

  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private shouldMaintainConnection = false;
  private browserListenersBound = false;

  private messageListeners = new Set<MessageHandler>();
  private statusListeners = new Set<StatusHandler>();

  configureHeartbeat(partial: Partial<HeartbeatConfig>): void {
    this.config = {
      pingIntervalMs: Math.max(5000, partial.pingIntervalMs ?? this.config.pingIntervalMs),
      heartbeatTimeoutMs: Math.max(15000, partial.heartbeatTimeoutMs ?? this.config.heartbeatTimeoutMs),
      reconnectDelaysMs:
        Array.isArray(partial.reconnectDelaysMs) && partial.reconnectDelaysMs.length > 0
          ? partial.reconnectDelaysMs
          : this.config.reconnectDelaysMs,
    };
    if (this.state === 'ONLINE' && this.activeConnectionId) {
      this.startHeartbeat(this.activeConnectionId);
    }
  }

  getHeartbeatConfig(): HeartbeatConfig {
    return { ...this.config };
  }

  getSnapshot(): SignalingSnapshot {
    return {
      state: this.state,
      connectionId: this.activeConnectionId,
      latencyMs: this.latencyMs,
      connectedSince: this.connectedSince,
      lastPongAt: this.lastPongAt,
      lastActivityAt: this.lastActivityAt,
      reconnectAttempt: this.reconnectAttempt,
      statusDetail: this.statusDetail,
      errorMessage: this.errorMessage,
    };
  }

  connect(url: string, deviceId: string, deviceName: string): void {
    this.bindBrowserEnvironmentEvents();

    const sameTarget = this.url === url && this.deviceId === deviceId;
    this.deviceName = deviceName;

    // Never tear down an already healthy or connecting socket for the same endpoint & device
    if (
      sameTarget &&
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) &&
      (this.state === 'ONLINE' || this.state === 'CONNECTING')
    ) {
      return;
    }

    this.url = url;
    this.deviceId = deviceId;
    this.shouldMaintainConnection = true;
    this.reconnectAttempt = 0;
    this.openSocket('CONNECTING', 'Iniciando conexión con el servidor...');
  }

  disconnect(): void {
    this.shouldMaintainConnection = false;
    this.clearReconnectTimer();
    this.clearHeartbeatTimers();
    this.activeConnectionId = null;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.transitionState('OFFLINE', {
      latencyMs: null,
      connectedSince: null,
      reconnectAttempt: 0,
      statusDetail: 'Desconectado manualmente',
      errorMessage: null,
    });
  }

  updateName(deviceName: string): void {
    if (this.deviceName === deviceName) return;
    this.deviceName = deviceName;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.state === 'ONLINE') {
      this.register();
    }
  }

  private bindBrowserEnvironmentEvents(): void {
    if (this.browserListenersBound || typeof window === 'undefined') return;
    this.browserListenersBound = true;

    window.addEventListener('offline', () => {
      if (!this.shouldMaintainConnection) return;
      this.clearHeartbeatTimers();
      this.clearReconnectTimer();
      this.activeConnectionId = null;
      if (this.ws) {
        try {
          this.ws.close(4001, 'Network offline');
        } catch {
          // ignore
        }
        this.ws = null;
      }
      this.transitionState('OFFLINE', {
        latencyMs: null,
        connectedSince: null,
        statusDetail: 'Sin conexión de red local / Internet',
        errorMessage: null,
      });
    });

    window.addEventListener('online', () => {
      if (!this.shouldMaintainConnection) return;
      this.reconnectAttempt = 0;
      this.openSocket('RECONNECTING', 'Red recuperada, reconectando...');
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !this.shouldMaintainConnection) return;
      // After OS sleep/wake, check whether heartbeat exceeded timeout
      if (this.state === 'ONLINE' && this.lastPongAt) {
        const silentMs = Date.now() - this.lastPongAt;
        if (silentMs > this.config.heartbeatTimeoutMs) {
          this.scheduleReconnect('Conexión suspendida tras inactividad, recuperando...');
        } else {
          this.sendPing();
        }
      } else if (this.state === 'OFFLINE' || this.state === 'ERROR') {
        this.openSocket('RECONNECTING', 'Verificando conexión al reactivar equipo...');
      }
    });
  }

  private openSocket(initialState: 'CONNECTING' | 'RECONNECTING', detail: string): void {
    this.clearReconnectTimer();
    this.clearHeartbeatTimers();

    // Invalidate any previous socket BEFORE closing it so its onclose/onerror are ignored
    const connId = createConnectionId();
    this.activeConnectionId = connId;

    if (this.ws) {
      const oldSocket = this.ws;
      this.ws = null;
      try {
        oldSocket.close(4000, 'Superseded by new connection');
      } catch {
        // ignore
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.transitionState('OFFLINE', {
        latencyMs: null,
        connectedSince: null,
        statusDetail: 'Sin conexión de red',
        errorMessage: null,
      });
      return;
    }

    this.transitionState(initialState, {
      statusDetail: detail,
      errorMessage: null,
    });

    try {
      const socket = new WebSocket(this.url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.activeConnectionId !== connId) return;
        this.statusDetail = 'Socket abierto, confirmando registro...';
        this.emitStatusIfChanged();
        this.register();
      };

      socket.onmessage = (ev) => {
        if (this.activeConnectionId !== connId) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const now = Date.now();
        this.lastActivityAt = now;
        const msgType = String(msg.type || '');

        if (msgType === 'registered') {
          this.reconnectAttempt = 0;
          this.lastPongAt = now;
          if (!this.connectedSince) {
            this.connectedSince = now;
          }
          this.transitionState('ONLINE', {
            connectedSince: this.connectedSince,
            lastPongAt: now,
            lastActivityAt: now,
            reconnectAttempt: 0,
            statusDetail: 'Comunicación confirmada',
            errorMessage: null,
          });
          this.startHeartbeat(connId);
          this.sendPing();
          for (const listener of this.messageListeners) {
            listener(msg);
          }
          return;
        }

        if (msgType === 'pong') {
          this.lastPongAt = now;
          if (typeof msg.clientTimestamp === 'number') {
            this.latencyMs = Math.max(1, now - msg.clientTimestamp);
          }
          if (this.state === 'ONLINE') {
            this.emitStatusIfChanged();
          }
          return;
        }

        // Any valid server message also refreshes connection health
        this.lastPongAt = now;
        for (const listener of this.messageListeners) {
          listener(msg);
        }
      };

      socket.onerror = () => {
        if (this.activeConnectionId !== connId) return;
        this.transitionState('ERROR', {
          statusDetail: 'Error en canal WebSocket',
          errorMessage: 'No se pudo mantener la comunicación con el servidor de señalización.',
        });
      };

      socket.onclose = (ev) => {
        if (this.activeConnectionId !== connId) return;
        this.clearHeartbeatTimers();
        this.ws = null;
        this.connectedSince = null;

        if (!this.shouldMaintainConnection || ev.code === 1000) {
          this.transitionState('OFFLINE', {
            latencyMs: null,
            connectedSince: null,
            statusDetail: 'Desconectado',
            errorMessage: null,
          });
          return;
        }

        this.scheduleReconnect(
          ev.reason ? `Conexión cerrada (${ev.reason})` : 'Conexión interrumpida, reconectando...'
        );
      };
    } catch (err) {
      if (this.activeConnectionId !== connId) return;
      this.transitionState('ERROR', {
        latencyMs: null,
        connectedSince: null,
        statusDetail: 'Error al abrir WebSocket',
        errorMessage: err instanceof Error ? err.message : 'Error de red',
      });
      if (this.shouldMaintainConnection) {
        this.scheduleReconnect('Reintentando tras error de conexión...');
      }
    }
  }

  private startHeartbeat(connId: string): void {
    this.clearHeartbeatTimers();

    this.pingTimer = window.setInterval(() => {
      if (this.activeConnectionId !== connId) return;
      this.sendPing();
    }, this.config.pingIntervalMs);

    this.watchdogTimer = window.setInterval(() => {
      if (this.activeConnectionId !== connId) return;
      if (this.state !== 'ONLINE') return;
      const lastOk = this.lastPongAt ?? this.connectedSince ?? Date.now();
      const elapsed = Date.now() - lastOk;
      if (elapsed >= this.config.heartbeatTimeoutMs) {
        this.scheduleReconnect(`Sin respuesta del servidor durante ${Math.round(elapsed / 1000)}s`);
      }
    }, 5000);
  }

  private sendPing(): void {
    this.send({ type: 'ping', timestamp: Date.now(), connectionId: this.activeConnectionId });
  }

  private scheduleReconnect(reason: string): void {
    if (!this.shouldMaintainConnection) return;
    if (this.reconnectTimer !== null) return; // Prevent concurrent reconnect loops

    const delays = this.config.reconnectDelaysMs;
    const delayMs = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
    this.reconnectAttempt += 1;

    this.clearHeartbeatTimers();
    this.activeConnectionId = null;
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close(4002, 'Reconnecting');
      } catch {
        // ignore
      }
    }

    this.transitionState('RECONNECTING', {
      latencyMs: null,
      connectedSince: null,
      reconnectAttempt: this.reconnectAttempt,
      statusDetail: `${reason} (reintento #${this.reconnectAttempt} en ${Math.round(delayMs / 1000)}s)`,
    });

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.shouldMaintainConnection) return;
      this.openSocket('RECONNECTING', `Reconectando (intento #${this.reconnectAttempt})...`);
    }, delayMs);
  }

  private clearHeartbeatTimers(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private register(): void {
    this.send({
      type: 'register',
      connectionId: this.activeConnectionId,
      deviceId: this.deviceId,
      deviceInfo: {
        name: this.deviceName,
        hostname: window.location.hostname,
        os: detectBrowserOs(),
        arch: navigator.platform || 'web',
        ownerUser: this.deviceName,
        agentType: 'browser',
        capabilities: ['webrtc-video', 'webrtc-data', 'clipboard', 'file-transfer', 'chat'],
      },
    });
  }

  send(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  onMessage(handler: MessageHandler): () => void {
    this.messageListeners.add(handler);
    return () => this.messageListeners.delete(handler);
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusListeners.add(handler);
    handler(this.getSnapshot());
    return () => this.statusListeners.delete(handler);
  }

  private transitionState(nextState: ConnectionState, patch: Partial<SignalingSnapshot>): void {
    const changed =
      this.state !== nextState ||
      (patch.latencyMs !== undefined && patch.latencyMs !== this.latencyMs) ||
      (patch.reconnectAttempt !== undefined && patch.reconnectAttempt !== this.reconnectAttempt) ||
      (patch.statusDetail !== undefined && patch.statusDetail !== this.statusDetail) ||
      (patch.errorMessage !== undefined && patch.errorMessage !== this.errorMessage);

    this.state = nextState;
    if (patch.latencyMs !== undefined) this.latencyMs = patch.latencyMs;
    if (patch.connectedSince !== undefined) this.connectedSince = patch.connectedSince;
    if (patch.lastPongAt !== undefined) this.lastPongAt = patch.lastPongAt;
    if (patch.lastActivityAt !== undefined) this.lastActivityAt = patch.lastActivityAt;
    if (patch.reconnectAttempt !== undefined) this.reconnectAttempt = patch.reconnectAttempt;
    if (patch.statusDetail !== undefined) this.statusDetail = patch.statusDetail;
    if (patch.errorMessage !== undefined) this.errorMessage = patch.errorMessage;

    if (changed) {
      this.emitStatusIfChanged();
    }
  }

  private emitStatusIfChanged(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.statusListeners) {
      listener(snapshot);
    }
  }
}

export const signalingClient = new SignalingClient();
