import type { AccentColorKey, LocalPreferences } from '../types';

const DEVICE_ID_KEY = 'remotedesk_device_id_v1';
const DEVICE_NAME_KEY = 'remotedesk_device_name_v1';
const PREFS_KEY = 'remotedesk_prefs_v1';

export function getOrCreateDeviceId(): string {
  const existing = localStorage.getItem(DEVICE_ID_KEY);
  if (existing && /^[A-Za-z0-9-]{6,32}$/.test(existing)) {
    return existing;
  }
  const arr = new Uint32Array(2);
  crypto.getRandomValues(arr);
  const num = ((arr[0] % 900000000) + 100000000).toString();
  const formatted = `${num.slice(0, 3)}-${num.slice(3, 6)}-${num.slice(6, 9)}`;
  localStorage.setItem(DEVICE_ID_KEY, formatted);
  return formatted;
}

export function getLocalDeviceName(): string {
  const saved = localStorage.getItem(DEVICE_NAME_KEY);
  if (saved) return saved;
  const os = detectBrowserOs();
  const defaultName = `Estación ${os.split(' ')[0]}`;
  localStorage.setItem(DEVICE_NAME_KEY, defaultName);
  return defaultName;
}

export function setLocalDeviceName(name: string): void {
  localStorage.setItem(DEVICE_NAME_KEY, name.trim() || 'Estación RemoteDesk');
}

export function detectBrowserOs(): string {
  const ua = navigator.userAgent;
  if (ua.includes('Windows NT 10.0')) return 'Windows 10/11';
  if (ua.includes('Windows')) return 'Windows';
  if (ua.includes('Mac OS X')) return 'macOS';
  if (ua.includes('Linux')) return 'Linux';
  if (ua.includes('Android')) return 'Android';
  return 'Navegador Web';
}

export function getDefaultSignalingUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function loadPreferences(): LocalPreferences {
  const defaults: LocalPreferences = {
    language: 'es',
    theme: 'dark',
    accent: 'cobalt',
    quality: 'auto',
    resolutionScale: 'native',
    fpsLimit: 30,
    remoteAudio: true,
    autoStartInfo: false,
    signalingUrl: getDefaultSignalingUrl(),
    recentIds: [],
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<LocalPreferences>;
    return {
      ...defaults,
      ...parsed,
      signalingUrl: parsed.signalingUrl || defaults.signalingUrl,
      recentIds: Array.isArray(parsed.recentIds) ? parsed.recentIds : [],
    };
  } catch {
    return defaults;
  }
}

export function savePreferences(prefs: LocalPreferences): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export const ACCENT_PALETTES: Record<AccentColorKey, { name: string; primary: string; hover: string; soft: string }> = {
  cobalt: {
    name: 'Azul Cobalto',
    primary: '#2563eb',
    hover: '#1d4ed8',
    soft: 'rgba(37, 99, 235, 0.12)',
  },
  emerald: {
    name: 'Verde Esmeralda',
    primary: '#059669',
    hover: '#047857',
    soft: 'rgba(5, 150, 105, 0.12)',
  },
  indigo: {
    name: 'Índigo Técnico',
    primary: '#4f46e5',
    hover: '#4338ca',
    soft: 'rgba(79, 70, 229, 0.12)',
  },
  amber: {
    name: 'Ámbar Industrial',
    primary: '#d97706',
    hover: '#b45309',
    soft: 'rgba(217, 119, 6, 0.12)',
  },
};

export function applyThemeAndAccent(theme: 'light' | 'dark', accent: AccentColorKey): void {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const palette = ACCENT_PALETTES[accent] || ACCENT_PALETTES.cobalt;
  root.style.setProperty('--rd-accent', palette.primary);
  root.style.setProperty('--rd-accent-hover', palette.hover);
  root.style.setProperty('--rd-accent-soft', palette.soft);
}
