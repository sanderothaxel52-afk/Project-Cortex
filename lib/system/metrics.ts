import os from 'node:os';
import { getDataDirectory, getSqliteFileSizeBytes } from '@/lib/db/sqlite';
import { validateLoopbackHttpUrl } from '@/lib/config/defaults';
import type {
  CortexSettings,
  MinecraftWorldState,
  OllamaStatus,
  ServiceProbe,
  SystemMetrics,
} from '@/lib/types/cortex';

export function collectSystemMetrics(settings: CortexSettings): SystemMetrics {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const load1 = os.loadavg()[0] ?? 0;
  const cpuLoadPercent =
    cpus.length > 0 ? Math.min(100, Math.round((load1 / cpus.length) * 1000) / 10) : 0;

  return {
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    hostname: os.hostname(),
    cpuCount: cpus.length,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cpuLoadPercent,
    totalMemoryBytes: totalMem,
    usedMemoryBytes: usedMem,
    freeMemoryBytes: freeMem,
    processRssBytes: process.memoryUsage().rss,
    uptimeSeconds: Math.floor(os.uptime()),
    dataDirectory: getDataDirectory(),
    sqliteBytes: getSqliteFileSizeBytes(),
    runtimeEnvironment:
      process.env.CORTEX_RUNTIME_MODE === 'tauri_sidecar' ? 'tauri_desktop' : 'web_local_preview',
    offlineLockActive: settings.offlineLock,
    capturedAt: new Date().toISOString(),
  };
}

export async function probeLoopbackWorker(
  url: string,
  timeoutMs = 750,
): Promise<{ online: boolean; latencyMs: number | null; detail: string }> {
  const check = validateLoopbackHttpUrl(url);
  if (!check.valid) {
    return { online: false, latencyMs: null, detail: check.error || 'Invalid loopback URL' };
  }
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${check.normalizedUrl}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    if (res.ok) {
      return { online: true, latencyMs, detail: `Responding at ${check.normalizedUrl}` };
    }
    return { online: false, latencyMs, detail: `HTTP ${res.status} at ${check.normalizedUrl}` };
  } catch {
    return { online: false, latencyMs: null, detail: `Not listening at ${check.normalizedUrl}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function buildServiceProbes(
  settings: CortexSettings,
  ollama: OllamaStatus,
): Promise<ServiceProbe[]> {
  const [mcProbe, pyProbe] = await Promise.all([
    probeLoopbackWorker(settings.minecraftWorkerUrl, 450),
    probeLoopbackWorker(settings.pythonWorkerUrl, 450),
  ]);

  return [
    {
      id: 'sqlite',
      name: 'SQLite Memory Store',
      endpoint: `${getDataDirectory()}/cortex.db`,
      status: 'online',
      detail: 'Active local WAL database via Node built-in node:sqlite.',
      latencyMs: 0,
    },
    {
      id: 'ollama',
      name: 'Ollama Inference Runtime',
      endpoint: ollama.baseUrl,
      status: ollama.reachable ? 'online' : 'offline',
      detail: ollama.reachable
        ? `${ollama.models.length} local model${ollama.models.length === 1 ? '' : 's'} discovered.`
        : ollama.error || 'Not running locally.',
      latencyMs: ollama.latencyMs,
    },
    {
      id: 'minecraft_worker',
      name: 'Mineflayer Worker',
      endpoint: settings.minecraftWorkerUrl,
      status: mcProbe.online ? 'online' : 'offline',
      detail: mcProbe.online
        ? mcProbe.detail
        : 'Phase 5 Node.js sidecar not running. Ready for localhost worker integration.',
      latencyMs: mcProbe.latencyMs,
    },
    {
      id: 'learning_worker',
      name: 'Python RL Worker',
      endpoint: settings.pythonWorkerUrl,
      status: pyProbe.online ? 'online' : 'offline',
      detail: pyProbe.online
        ? pyProbe.detail
        : 'Optional PyTorch/Gymnasium training service not started.',
      latencyMs: pyProbe.latencyMs,
    },
    {
      id: 'tauri_ipc',
      name: 'Tauri 2 Native Host',
      endpoint:
        process.env.CORTEX_RUNTIME_MODE === 'tauri_sidecar'
          ? 'IPC Active (Sidecar)'
          : 'Web preview mode',
      status: process.env.CORTEX_RUNTIME_MODE === 'tauri_sidecar' ? 'online' : 'not_configured',
      detail:
        process.env.CORTEX_RUNTIME_MODE === 'tauri_sidecar'
          ? 'Running inside Tauri 2 desktop host via bundled Node.js sidecar on 127.0.0.1.'
          : 'Running in browser workbench mode. Native bridge and Rust sidecar configured in src-tauri/.',
      latencyMs: null,
    },
  ];
}

export function buildDisconnectedMinecraftState(settings: CortexSettings): MinecraftWorldState {
  return {
    workerConnected: false,
    serverConnected: false,
    endpoint: `${settings.minecraftHost}:${settings.minecraftPort}`,
    username: settings.minecraftUsername,
    version: settings.minecraftVersion,
    position: null,
    rotation: null,
    health: null,
    hunger: null,
    biome: null,
    timeOfDay: null,
    weather: null,
    inventory: [],
    nearbyEntities: [],
    nearbyBlocks: [],
    threats: [],
    navigationTarget: null,
    lastUpdatedAt: null,
    statusMessage:
      'Local Mineflayer worker is not running. Start the Minecraft sidecar to connect to a local or LAN Java Edition server.',
  };
}
