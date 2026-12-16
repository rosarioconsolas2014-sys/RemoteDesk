import type { IceConfigResponse, RtcStatsMetrics } from '../types';

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  const fallback: RTCIceServer[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  try {
    const res = await fetch('/api/config/ice');
    if (!res.ok) return fallback;
    const cfg = (await res.json()) as IceConfigResponse;
    const servers: RTCIceServer[] = [];
    if (Array.isArray(cfg.stunServers) && cfg.stunServers.length > 0) {
      servers.push({ urls: cfg.stunServers });
    }
    if (cfg.turnUrl) {
      const turnEntry: RTCIceServer = { urls: cfg.turnUrl };
      if (cfg.turnUsername) turnEntry.username = cfg.turnUsername;
      if (cfg.turnCredential && cfg.turnCredential !== '••••••••') {
        turnEntry.credential = cfg.turnCredential;
      }
      servers.push(turnEntry);
    }
    return servers.length > 0 ? servers : fallback;
  } catch {
    return fallback;
  }
}

export class RtcPeerManager {
  public pc: RTCPeerConnection | null = null;
  public dataChannel: RTCDataChannel | null = null;
  private statsTimer: number | null = null;
  private lastBytes = 0;
  private lastStatsTime = 0;
  private pendingCandidates: RTCIceCandidateInit[] = [];

  async init(
    role: 'controller' | 'host',
    callbacks: {
      onIceCandidate: (candidate: RTCIceCandidateInit) => void;
      onRemoteStream: (stream: MediaStream) => void;
      onDataMessage: (data: string) => void;
      onDataOpen: () => void;
      onStats: (stats: RtcStatsMetrics) => void;
      onConnectionType: (connType: string) => void;
      onStateChange: (state: RTCPeerConnectionState) => void;
    },
    localStream?: MediaStream | null
  ): Promise<void> {
    this.close();
    const iceServers = await fetchIceServers();
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        callbacks.onIceCandidate(event.candidate.toJSON());
      }
    };

    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        callbacks.onRemoteStream(event.streams[0]);
      } else {
        const ms = new MediaStream([event.track]);
        callbacks.onRemoteStream(ms);
      }
    };

    pc.onconnectionstatechange = () => {
      callbacks.onStateChange(pc.connectionState);
    };

    if (localStream) {
      for (const track of localStream.getTracks()) {
        pc.addTrack(track, localStream);
      }
    }

    const bindDataChannel = (dc: RTCDataChannel) => {
      this.dataChannel = dc;
      dc.onopen = () => callbacks.onDataOpen();
      dc.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          callbacks.onDataMessage(ev.data);
        }
      };
    };

    if (role === 'controller') {
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
      const dc = pc.createDataChannel('remotedesk-data', { ordered: true });
      bindDataChannel(dc);
    } else {
      pc.ondatachannel = (event) => {
        bindDataChannel(event.channel);
      };
    }

    this.lastBytes = 0;
    this.lastStatsTime = Date.now();
    this.statsTimer = window.setInterval(async () => {
      if (!this.pc) return;
      try {
        const report = await this.pc.getStats();
        let rttMs: number | null = null;
        let bytesNow = 0;
        let fps = 0;
        let resolution = '';
        let transportType = 'WebRTC';
        let selectedPairId = '';
        const candidates = new Map<string, { candidateType?: string; protocol?: string }>();

        report.forEach((stat) => {
          if (stat.type === 'transport' && stat.selectedCandidatePairId) {
            selectedPairId = stat.selectedCandidatePairId;
          }
          if (stat.type === 'remote-candidate' || stat.type === 'local-candidate') {
            candidates.set(stat.id, { candidateType: stat.candidateType, protocol: stat.protocol });
          }
        });

        report.forEach((stat) => {
          if (stat.type === 'candidate-pair' && (stat.id === selectedPairId || stat.nominated)) {
            if (typeof stat.currentRoundTripTime === 'number') {
              rttMs = Math.round(stat.currentRoundTripTime * 1000);
            }
            const cand = candidates.get(stat.remoteCandidateId) || candidates.get(stat.localCandidateId);
            if (cand?.candidateType === 'host') {
              transportType = 'LAN Directo (P2P)';
              callbacks.onConnectionType('webrtc-lan');
            } else if (cand?.candidateType === 'relay') {
              transportType = 'Retransmisión TURN';
              callbacks.onConnectionType('webrtc-turn');
            } else if (cand?.candidateType) {
              transportType = 'Internet (STUN P2P)';
              callbacks.onConnectionType('webrtc-p2p');
            }
          }
          if (stat.type === 'inbound-rtp' && stat.kind === 'video') {
            bytesNow += Number(stat.bytesReceived || 0);
            if (typeof stat.framesPerSecond === 'number') fps = Math.round(stat.framesPerSecond);
            if (stat.frameWidth && stat.frameHeight) {
              resolution = `${stat.frameWidth}x${stat.frameHeight}`;
            }
          }
          if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
            bytesNow += Number(stat.bytesSent || 0);
            if (typeof stat.framesPerSecond === 'number' && !fps) fps = Math.round(stat.framesPerSecond);
            if (stat.frameWidth && stat.frameHeight && !resolution) {
              resolution = `${stat.frameWidth}x${stat.frameHeight}`;
            }
          }
        });

        const now = Date.now();
        const elapsedSec = Math.max(0.5, (now - this.lastStatsTime) / 1000);
        const bitrateKbps = this.lastBytes > 0 && bytesNow >= this.lastBytes
          ? Math.round(((bytesNow - this.lastBytes) * 8) / elapsedSec / 1000)
          : 0;
        this.lastBytes = bytesNow;
        this.lastStatsTime = now;

        callbacks.onStats({ rttMs, bitrateKbps, fps, resolution, transportType });
      } catch {
        // ignore transient stats error
      }
    }, 1500);
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    if (!this.pc) throw new Error('PeerConnection no inicializada');
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return offer;
  }

  async handleOffer(offer: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit> {
    if (!this.pc) throw new Error('PeerConnection no inicializada');
    await this.pc.setRemoteDescription(new RTCSessionDescription(offer));
    for (const c of this.pendingCandidates) {
      await this.pc.addIceCandidate(new RTCIceCandidate(c));
    }
    this.pendingCandidates = [];
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    return answer;
  }

  async handleAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.pc) return;
    await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
    for (const c of this.pendingCandidates) {
      await this.pc.addIceCandidate(new RTCIceCandidate(c));
    }
    this.pendingCandidates = [];
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.pc) return;
    if (!this.pc.remoteDescription) {
      this.pendingCandidates.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // ignore stale candidate
    }
  }

  sendData(payload: Record<string, unknown>): boolean {
    if (this.dataChannel && this.dataChannel.readyState === 'open') {
      this.dataChannel.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  async updateVideoBitrate(quality: 'auto' | 'high' | 'balanced' | 'low'): Promise<void> {
    if (!this.pc) return;
    const maxBitrateMap = {
      auto: 2500000,
      high: 4500000,
      balanced: 1500000,
      low: 600000,
    };
    const sender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (!sender) return;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = maxBitrateMap[quality];
      await sender.setParameters(params);
    } catch {
      // ignore unsupported parameter update
    }
  }

  close(): void {
    if (this.statsTimer) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.dataChannel) {
      this.dataChannel.close();
      this.dataChannel = null;
    }
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.pendingCandidates = [];
  }
}
