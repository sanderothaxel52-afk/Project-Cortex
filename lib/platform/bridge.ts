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

/**
 * Abstract boundary between the React frontend and native/local backends.
 * - Currently active: WebLocalApiBridge (calls Next.js loopback /api/* backed by node:sqlite).
 * - Future Phase 8 Tauri 2 wrapper: TauriIpcBridge (maps these exact methods to Rust invoke() commands).
 */
export interface CortexPlatformBridge {
  readonly runtime: 'web_local_preview' | 'tauri_desktop';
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

/**
 * Exact Tauri 2 command catalog planned for Phase 8 Rust backend integration.
 */
export const TAURI_IPC_COMMANDS = [
  { command: 'cortex_get_system_metrics', service: 'Rust host monitor', description: 'Reads native Windows CPU, RAM, GPU, and AppData disk usage.' },
  { command: 'inspect_system', service: 'Setup inspector', description: 'Probes installed runtimes (Ollama, Node.js, npm, Python, Git, Java).' },
  { command: 'check_service_status', service: 'Service manager', description: 'Reports ownership, PID, liveness, and bounded retry counts for managed processes.' },
  { command: 'start_cortex', service: 'Training controller', description: 'Transitions native controller to running when emergency lock is clear.' },
  { command: 'pause_cortex', service: 'Training controller', description: 'Pauses autonomous actions while preserving working memory and checkpoints.' },
  { command: 'resume_cortex', service: 'Training controller', description: 'Resumes operation if emergency lock is clear and services are healthy.' },
  { command: 'stop_cortex', service: 'Training controller', description: 'Stops Cortex-managed workers cleanly while leaving external Ollama running.' },
  { command: 'emergency_stop', service: 'Safety guard', description: 'Latches emergency stop and immediately terminates Cortex-managed worker processes.' },
  { command: 'start_ollama', service: 'Model Service', description: 'Starts local Ollama on 127.0.0.1:11434 or reuses existing Cortex-managed PID.' },
  { command: 'start_minecraft_worker', service: 'Minecraft Worker', description: 'Spawns confined workers/minecraft/worker.js with duplicate prevention.' },
  { command: 'start_learning_worker', service: 'Learning Service', description: 'Spawns isolated .venv Python RL worker with duplicate prevention.' },
  { command: 'stop_worker', service: 'Service manager', description: 'Cleanly terminates an allowlisted Cortex-managed child process.' },
  { command: 'cortex_install_runtime_winget', service: 'Setup installer', description: 'Installs allowlisted official packages only (Ollama, Node.js LTS, Python 3.12, Git) via winget.' },
  { command: 'cortex_set_offline_firewall', service: 'Privacy Guard', description: 'Enforces loopback-only network policy for packaged executable.' },
] as const;

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const webLocalApiBridge: CortexPlatformBridge = {
  runtime: 'web_local_preview',
  async bootstrap() {
    const res = await fetch('/api/bootstrap', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Failed to load local workspace (${res.status}).`);
    return res.json();
  },
  async saveSettings(partial) {
    const res = await fetch('/api/settings', {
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
    const res = await fetch(`/api/ollama/status${qs}`, { cache: 'no-store' });
    return res.json();
  },
  async testOllamaModel(model) {
    const res = await fetch('/api/ollama/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    });
    return res.json();
  },
  async sendControllerCommand(command, mode) {
    const res = await fetch('/api/cognitive/control', {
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
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'episodic', payload }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create episodic memory.');
    return data.item;
  },
  async createSemanticMemory(payload) {
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'semantic', payload }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create semantic memory.');
    return data.item;
  },
  async createProceduralSkill(payload) {
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'procedural', payload }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create procedural skill.');
    return data.item;
  },
  async deleteMemory(kind, id) {
    const res = await fetch(`/api/memories?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error('Failed to delete memory record.');
  },
  async createGoal(payload) {
    const res = await fetch('/api/goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create goal.');
    return data.goal;
  },
  async updateGoal(id, patch) {
    const res = await fetch('/api/goals', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...patch }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update goal.');
    return data.goal;
  },
  async deleteGoal(id) {
    const res = await fetch(`/api/goals?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error('Failed to delete goal.');
  },
  async sendOperatorMessage(content, includeContext) {
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, includeContext }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to send message.');
    return data;
  },
};
