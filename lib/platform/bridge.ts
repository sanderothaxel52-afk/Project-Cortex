import { validateLoopbackHttpUrl } from '@/lib/config/defaults';
import type {
  CortexSettings,
  DashboardBootstrapPayload,
  DecisionRecord,
  EpisodicMemoryRecord,
  GoalRecord,
  OllamaStatus,
  ProceduralSkillRecord,
  SemanticMemoryRecord,
} from '@/lib/types/cortex';

export interface SidecarStatus {
  running: boolean;
  ready: boolean;
  pid: number | null;
  port: number | null;
  url: string | null;
  data_dir: string;
  portable_mode: boolean;
  restart_count: number;
  last_error: string | null;
  diagnostic_tail: string | null;
}

export interface CortexPlatformBridge {
  readonly runtime: 'web_local_preview' | 'tauri_desktop';
  resolveApiBaseUrl(): Promise<string>;
  getSidecarStatus(): Promise<SidecarStatus | null>;
  bootstrap(): Promise<DashboardBootstrapPayload>;
  saveSettings(partial: Partial<CortexSettings>): Promise<CortexSettings>;
  checkOllama(baseUrl?: string): Promise<OllamaStatus>;
  testOllamaModel(model: string): Promise<{ ok: boolean; latencyMs: number | null; reply: string | null; error: string | null }>;
  sendControllerCommand(command: 'start' | 'pause' | 'resume' | 'stop' | 'emergency_stop' | 'step' | 'reset', mode?: CortexSettings['operatingMode']): Promise<void>;
  createEpisodicMemory(payload: Omit<EpisodicMemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'vector' | 'embeddingSource'>): Promise<EpisodicMemoryRecord>;
  createSemanticMemory(payload: Omit<SemanticMemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'vector' | 'embeddingSource'>): Promise<SemanticMemoryRecord>;
  createProceduralSkill(payload: Omit<ProceduralSkillRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<ProceduralSkillRecord>;
  deleteMemory(kind: 'episodic' | 'semantic' | 'procedural', id: string): Promise<void>;
  createGoal(payload: Omit<GoalRecord, 'id' | 'createdAt' | 'updatedAt' | 'priorityScore'>): Promise<GoalRecord>;
  updateGoal(id: string, patch: Partial<GoalRecord>): Promise<GoalRecord>;
  deleteGoal(id: string): Promise<void>;
  sendOperatorMessage(content: string, includeContext: boolean): Promise<{ decision?: DecisionRecord }>;
}

export const TAURI_IPC_COMMANDS = [
  { command: 'cortex_get_sidecar_endpoint', service: 'Sidecar manager', description: 'Returns the verified loopback URL (http://127.0.0.1:<port>) of the bundled Next.js server.' },
  { command: 'cortex_get_sidecar_status', service: 'Sidecar manager', description: 'Reports PID, readiness, data directory, portable mode flag, restart count, and diagnostics.' },
  { command: 'cortex_restart_sidecar', service: 'Sidecar manager', description: 'Gracefully terminates and restarts the Cortex-owned Node.js sidecar on a fresh port.' },
  { command: 'cortex_get_system_metrics', service: 'Rust host monitor', description: 'Reads native Windows CPU, RAM, GPU, and AppData disk usage.' },
  { command: 'inspect_system', service: 'Setup inspector', description: 'Probes installed runtimes (Ollama, Node.js, npm, Python, Git, Java).' },
  { command: 'check_service_status', service: 'Service manager', description: 'Reports ownership, PID, liveness, and bounded retry counts for managed processes.' },
  { command: 'start_cortex', service: 'Training controller', description: 'Proxies START TRAINING to the live local Next.js orchestrator over loopback.' },
  { command: 'pause_cortex', service: 'Training controller', description: 'Proxies PAUSE to the local Next.js orchestrator while preserving state.' },
  { command: 'resume_cortex', service: 'Training controller', description: 'Proxies RESUME after verifying emergency lock is clear.' },
  { command: 'stop_cortex', service: 'Training controller', description: 'Stops autonomous loop and Cortex-managed workers while keeping external Ollama running.' },
  { command: 'emergency_stop', service: 'Safety guard', description: 'Immediately latches emergency stop, terminates Cortex-managed workers, and notifies backend.' },
  { command: 'reset_emergency_stop', service: 'Safety guard', description: 'Clears the emergency stop latch after confirming reset with the local Next.js backend.' },
  { command: 'start_ollama', service: 'Model Service', description: 'Starts local Ollama on 127.0.0.1:11434 or reuses existing Cortex-managed PID.' },
  { command: 'start_minecraft_worker', service: 'Minecraft Worker', description: 'Provisions bundled worker source and launches Mineflayer worker on 127.0.0.1:4101.' },
  { command: 'start_learning_worker', service: 'Learning Service', description: 'Provisions bundled Python worker source and launches on 127.0.0.1:4102.' },
  { command: 'stop_worker', service: 'Service manager', description: 'Cleanly terminates an allowlisted Cortex-managed child process.' },
  { command: 'cortex_install_runtime_winget', service: 'Setup installer', description: 'Installs allowlisted official packages only (Ollama, Node.js LTS, Python 3.12, Git) via winget.' },
  { command: 'cortex_set_offline_firewall', service: 'Privacy Guard', description: 'Enforces loopback-only network policy for packaged executable.' },
] as const;

interface TauriInternals {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    '__TAURI_INTERNALS__' in window &&
    typeof (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__?.invoke === 'function'
  );
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Tauri native runtime is not available in browser preview mode.');
  }
  const internals = (window as unknown as { __TAURI_INTERNALS__: TauriInternals }).__TAURI_INTERNALS__;
  return internals.invoke<T>(cmd, args);
}

let cachedSidecarOrigin: string | null = null;

export function clearCachedSidecarOrigin(): void {
  cachedSidecarOrigin = null;
}

async function resolveTauriSidecarOrigin(): Promise<string> {
  if (cachedSidecarOrigin) return cachedSidecarOrigin;
  const endpoint = await tauriInvoke<string>('cortex_get_sidecar_endpoint');
  const validated = validateLoopbackHttpUrl(endpoint);
  if (!validated.valid || !validated.normalizedUrl) {
    throw new Error(validated.error || 'Tauri returned an invalid non-loopback sidecar URL.');
  }
  cachedSidecarOrigin = validated.normalizedUrl;
  return cachedSidecarOrigin;
}

function buildBridge(runtime: 'web_local_preview' | 'tauri_desktop'): CortexPlatformBridge {
  const resolveApiBaseUrl = async (): Promise<string> => {
    if (runtime === 'tauri_desktop') {
      return resolveTauriSidecarOrigin();
    }
    return '';
  };

  const apiFetch = async (path: string, init?: RequestInit): Promise<Response> => {
    const base = await resolveApiBaseUrl();
    try {
      return await fetch(`${base}${path}`, {
        ...init,
        cache: 'no-store',
      });
    } catch (err) {
      if (runtime === 'tauri_desktop') {
        clearCachedSidecarOrigin();
      }
      throw new Error(
        err instanceof Error
          ? `Unable to reach local Cortex backend (${err.message}).`
          : 'Unable to reach local Cortex backend.',
      );
    }
  };

  return {
    runtime,
    resolveApiBaseUrl,
    async getSidecarStatus() {
      if (runtime !== 'tauri_desktop') return null;
      return tauriInvoke<SidecarStatus>('cortex_get_sidecar_status');
    },
    async bootstrap() {
      const res = await apiFetch('/api/bootstrap');
      if (!res.ok) throw new Error(`Failed to load local workspace (${res.status}).`);
      return res.json();
    },
    async saveSettings(partial) {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save local settings.');
      return data.settings;
    },
    async checkOllama(baseUrl) {
      const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
      const res = await apiFetch(`/api/ollama/status${qs}`);
      return res.json();
    },
    async testOllamaModel(model) {
      const res = await apiFetch('/api/ollama/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      });
      return res.json();
    },
    async sendControllerCommand(command, mode) {
      if (runtime === 'tauri_desktop' && command === 'emergency_stop') {
        await tauriInvoke('emergency_stop');
        return;
      }
      if (runtime === 'tauri_desktop' && command === 'reset') {
        await tauriInvoke('reset_emergency_stop');
      }
      const res = await apiFetch('/api/cognitive/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, mode }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update cognitive controller.');
      }
    },
    async createEpisodicMemory(payload) {
      const res = await apiFetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'episodic', payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create episodic memory.');
      return data.item;
    },
    async createSemanticMemory(payload) {
      const res = await apiFetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'semantic', payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create semantic memory.');
      return data.item;
    },
    async createProceduralSkill(payload) {
      const res = await apiFetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'procedural', payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create procedural skill.');
      return data.item;
    },
    async deleteMemory(kind, id) {
      const res = await apiFetch(`/api/memories?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete memory record.');
    },
    async createGoal(payload) {
      const res = await apiFetch('/api/goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create goal.');
      return data.goal;
    },
    async updateGoal(id, patch) {
      const res = await apiFetch('/api/goals', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update goal.');
      return data.goal;
    },
    async deleteGoal(id) {
      const res = await apiFetch(`/api/goals?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete goal.');
    },
    async sendOperatorMessage(content, includeContext) {
      const res = await apiFetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, includeContext }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send message.');
      return data;
    },
  };
}

export const webLocalApiBridge: CortexPlatformBridge = buildBridge('web_local_preview');
export const tauriDesktopBridge: CortexPlatformBridge = buildBridge('tauri_desktop');

export function getActivePlatformBridge(): CortexPlatformBridge {
  return isTauriRuntime() ? tauriDesktopBridge : webLocalApiBridge;
}
