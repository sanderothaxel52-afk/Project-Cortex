import type { CortexSettings } from '@/lib/types/cortex';

export const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
export const DEFAULT_MINECRAFT_WORKER_URL = 'http://127.0.0.1:4101';
export const DEFAULT_PYTHON_WORKER_URL = 'http://127.0.0.1:4102';

export function createDefaultSettings(): CortexSettings {
  return {
    agentName: 'Cortex',
    agentPersona:
      'Analytical, transparent autonomous agent operating exclusively on local hardware. Reports verified observations and real memory state only.',
    operatingMode: 'manual',
    offlineLock: true,
    ollamaBaseUrl: DEFAULT_OLLAMA_URL,
    activeReasoningModel: '',
    activeEmbeddingModel: '',
    contextLength: 4096,
    temperature: 0.2,
    maxOutputTokens: 512,
    computePreference: 'auto',
    requestTimeoutMs: 45000,
    loadBehavior: 'load_on_demand',
    workingMemoryCapacity: 12,
    minecraftHost: '127.0.0.1',
    minecraftPort: 25565,
    minecraftUsername: 'CortexAgent',
    minecraftAuth: 'offline',
    minecraftVersion: '1.21.1',
    minecraftWorkerUrl: DEFAULT_MINECRAFT_WORKER_URL,
    pythonWorkerUrl: DEFAULT_PYTHON_WORKER_URL,
    updatedAt: new Date().toISOString(),
  };
}

export interface LoopbackValidationResult {
  valid: boolean;
  normalizedUrl: string;
  error: string | null;
}

/**
 * Strictly ensures service endpoints target local loopback only (127.0.0.1, localhost, [::1])
 * over HTTP with no embedded credentials. Blocks all cloud or LAN/external hosts.
 */
export function validateLoopbackHttpUrl(rawUrl: string): LoopbackValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: '', error: 'Endpoint URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: '', error: 'Enter a valid HTTP URL (for example http://127.0.0.1:11434).' };
  }

  if (parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Only local HTTP loopback endpoints are permitted (http://127.0.0.1:<port>).',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Credentials are not allowed inside local endpoint URLs.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOOPBACK_HOSTS.has(host)) {
    return {
      valid: false,
      normalizedUrl: '',
      error: `Blocked non-local host "${parsed.hostname}". Project Cortex only connects to 127.0.0.1 or localhost.`,
    };
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { valid: false, normalizedUrl: '', error: 'Port must be between 1 and 65535.' };
    }
  }

  const cleanOrigin = `${parsed.protocol}//${parsed.host}`;
  return { valid: true, normalizedUrl: cleanOrigin, error: null };
}

/**
 * Validates Minecraft server host is local loopback or private RFC1918 LAN only.
 */
export function validateLocalMinecraftHost(rawHost: string): { valid: boolean; host: string; error: string | null } {
  const host = rawHost.trim().toLowerCase();
  if (!host) {
    return { valid: false, host: '', error: 'Minecraft server address is required.' };
  }

  if (ALLOWED_LOOPBACK_HOSTS.has(host)) {
    return { valid: true, host, error: null };
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.every((n) => n >= 0 && n <= 255)) {
      const [a, b] = octets;
      const isPrivateLan =
        a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
      if (isPrivateLan) {
        return { valid: true, host, error: null };
      }
    }
  }

  return {
    valid: false,
    host: '',
    error: 'Minecraft host must be localhost, 127.0.0.1, or a private LAN IP address.',
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
