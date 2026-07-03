/**
 * API Configuration
 * Supports both build-time env vars and runtime window config
 * Priority: window.ODC_CLOUD_API > import.meta.env > Vite base path
 */

// Runtime config (can be injected after build)
declare global {
  interface Window {
    ODC_CLOUD_API?: {
      API_BASE?: string;
      WS_BASE?: string;
    };
  }
}

const runtimeConfig = typeof window !== 'undefined' ? window.ODC_CLOUD_API : undefined;

const appBase = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

function resolveApiBase(): string {
  if (runtimeConfig?.API_BASE !== undefined) return runtimeConfig.API_BASE;
  if (import.meta.env.VITE_API_BASE_URL) return import.meta.env.VITE_API_BASE_URL;
  return appBase;
}

function resolveWsBase(): string {
  if (runtimeConfig?.WS_BASE !== undefined) return runtimeConfig.WS_BASE;
  if (import.meta.env.VITE_WS_BASE_URL) return import.meta.env.VITE_WS_BASE_URL;
  if (!appBase || typeof window === 'undefined') return '';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${appBase}`;
}

/**
 * Get full API URL (e.g. /auth/login -> /odc-cloud-dev/api/auth/login)
 */
export function getApiUrl(path: string): string {
  if (path.startsWith('http')) return path;
  const apiPath = path.startsWith('/api') ? path : `/api${path}`;
  const apiBase = resolveApiBase();
  if (apiBase) {
    return `${apiBase}${apiPath}`;
  }
  return apiPath;
}

/**
 * Get full WebSocket URL for SSH terminal
 */
export function getWsUrl(token: string, username: string): string {
  const params = new URLSearchParams({ token, username });
  const wsBase = resolveWsBase();
  if (wsBase) {
    return `${wsBase}/ws/ssh?${params.toString()}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${appBase}/ws/ssh?${params.toString()}`;
}

/**
 * WebSocket URL for ODC status monitor (admin only)
 */
export function getOdcStatusWsUrl(token: string): string {
  const params = new URLSearchParams({ token });
  const wsBase = resolveWsBase();
  if (wsBase) {
    return `${wsBase}/ws/odc-status?${params.toString()}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${appBase}/ws/odc-status?${params.toString()}`;
}
