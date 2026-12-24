export type NavSection =
  | 'overview'
  | 'setup'
  | 'brain'
  | 'decisions'
  | 'memories'
  | 'goals'
  | 'minecraft'
  | 'learning'
  | 'models'
  | 'console'
  | 'settings';

export type OperatingMode = 'manual' | 'assisted' | 'autonomous' | 'research';

export type CognitivePhase =
  | 'OBSERVE'
  | 'INTERPRET'
  | 'REMEMBER'
  | 'REASON'
  | 'PLAN'
  | 'ACT'
  | 'EVALUATE'
  | 'LEARN';

export type ControllerStatus = 'idle' | 'running' | 'paused' | 'stopped' | 'emergency_stopped';

export type MemoryKind = 'episodic' | 'semantic' | 'procedural';

export type EpistemicStatus = 'verified' | 'inferred' | 'uncertain';

export type GoalTier = 'long_term' | 'medium_term' | 'immediate' | 'maintenance' | 'exploration';

export type GoalOrigin = 'human' | 'ai';

export type GoalStatus = 'active' | 'blocked' | 'completed' | 'abandoned';

export type ComputePreference = 'auto' | 'gpu' | 'cpu';

export type LoadBehavior = 'keep_loaded' | 'unload_after_idle' | 'load_on_demand';

export interface CortexSettings {
  agentName: string;
  agentPersona: string;
  operatingMode: OperatingMode;
  offlineLock: boolean;
  ollamaBaseUrl: string;
  activeReasoningModel: string;
  activeEmbeddingModel: string;
  contextLength: number;
  temperature: number;
  maxOutputTokens: number;
  computePreference: ComputePreference;
  requestTimeoutMs: number;
  loadBehavior: LoadBehavior;
  workingMemoryCapacity: number;
  minecraftHost: string;
  minecraftPort: number;
  minecraftUsername: string;
  minecraftAuth: 'offline' | 'microsoft';
  minecraftVersion: string;
  pythonWorkerUrl: string;
  minecraftWorkerUrl: string;
  updatedAt: string;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
  family: string | null;
  parameterSize: string | null;
  quantizationLevel: string | null;
}

export interface OllamaStatus {
  reachable: boolean;
  baseUrl: string;
  installedHint: string;
  models: OllamaModelInfo[];
  lastCheckedAt: string;
  error: string | null;
  latencyMs: number | null;
}

export interface SystemMetrics {
  platform: string;
  arch: string;
  nodeVersion: string;
  hostname: string;
  cpuCount: number;
  cpuModel: string;
  cpuLoadPercent: number;
  totalMemoryBytes: number;
  usedMemoryBytes: number;
  freeMemoryBytes: number;
  processRssBytes: number;
  uptimeSeconds: number;
  dataDirectory: string;
  sqliteBytes: number;
  runtimeEnvironment: 'web_local_preview' | 'tauri_desktop';
  offlineLockActive: boolean;
  capturedAt: string;
}

export interface ServiceProbe {
  id: 'sqlite' | 'ollama' | 'minecraft_worker' | 'learning_worker' | 'tauri_ipc';
  name: string;
  endpoint: string;
  status: 'online' | 'offline' | 'not_configured';
  detail: string;
  latencyMs: number | null;
}

export interface EpisodicMemoryRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  situation: string;
  context: string;
  actions: string[];
  outcome: string;
  success: boolean;
  lessons: string;
  location: string;
  confidence: number;
  importance: number;
  tags: string[];
  embeddingSource: 'ollama' | 'local_lexical';
  vector: number[];
}

export interface SemanticMemoryRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  concept: string;
  fact: string;
  relationship: string;
  epistemicStatus: EpistemicStatus;
  source: string;
  confidence: number;
  importance: number;
  tags: string[];
  embeddingSource: 'ollama' | 'local_lexical';
  vector: number[];
}

export interface ProceduralSkillRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  name: string;
  description: string;
  preconditions: string[];
  requiredResources: string[];
  procedureSteps: string[];
  expectedOutcome: string;
  failureConditions: string[];
  attempts: number;
  successes: number;
  version: number;
  confidence: number;
  importance: number;
  tags: string[];
}

export interface MemorySearchMatch<T> {
  item: T;
  score: number;
  matchReason: 'keyword' | 'vector' | 'hybrid';
}

export interface GoalRecord {
  id: string;
  parentId: string | null;
  title: string;
  description: string;
  tier: GoalTier;
  origin: GoalOrigin;
  status: GoalStatus;
  progress: number;
  importance: number;
  urgency: number;
  feasibility: number;
  risk: number;
  resourceReadiness: number;
  priorityScore: number;
  dependencies: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DecisionRecord {
  id: string;
  createdAt: string;
  situationSummary: string;
  retrievedMemoryIds: string[];
  objective: string;
  candidateActions: string[];
  selectedAction: string;
  justification: string;
  confidence: number;
  executionResult: string;
  modelUsed: string;
  latencyMs: number | null;
  status: 'proposed' | 'approved' | 'executed' | 'failed' | 'rejected';
}

export interface ConversationMessage {
  id: string;
  createdAt: string;
  role: 'operator' | 'cortex' | 'system';
  content: string;
  modelUsed: string | null;
  latencyMs: number | null;
  contextSnapshot: string | null;
}

export interface CognitiveEvent {
  id: string;
  createdAt: string;
  phase: CognitivePhase;
  module: string;
  summary: string;
  detail: string;
  severity: 'info' | 'warn' | 'error';
}

export interface WorkingMemoryItem {
  id: string;
  label: string;
  content: string;
  category: 'observation' | 'goal' | 'constraint' | 'uncertainty' | 'entity' | 'plan';
  relevance: number;
  addedAt: string;
}

export interface ControllerState {
  status: ControllerStatus;
  mode: OperatingMode;
  phase: CognitivePhase;
  cycleCount: number;
  lastTickAt: string | null;
  lastError: string | null;
  activeObjective: string | null;
  workingMemory: WorkingMemoryItem[];
}

export interface MinecraftWorldState {
  workerConnected: boolean;
  serverConnected: boolean;
  endpoint: string;
  username: string;
  version: string;
  position: { x: number; y: number; z: number } | null;
  rotation: { yaw: number; pitch: number } | null;
  health: number | null;
  hunger: number | null;
  biome: string | null;
  timeOfDay: string | null;
  weather: string | null;
  inventory: Array<{ name: string; count: number; slot: number }>;
  nearbyEntities: Array<{ name: string; type: string; distance: number }>;
  nearbyBlocks: Array<{ name: string; count: number }>;
  threats: string[];
  navigationTarget: string | null;
  lastUpdatedAt: string | null;
  statusMessage: string;
}

export interface LearningSummary {
  workerConnected: boolean;
  workerEndpoint: string;
  statusMessage: string;
  totalTasks: number;
  successfulTasks: number;
  failedTasks: number;
  deaths: number;
  explorationDistance: number;
  resourcesCollected: number;
  trainingEpisodes: number;
  goalsCompleted: number;
  goalsActive: number;
  memoryCounts: {
    episodic: number;
    semantic: number;
    procedural: number;
    total: number;
  };
  decisionsCount: number;
  skillStats: Array<{
    id: string;
    name: string;
    attempts: number;
    successes: number;
    successRate: number;
    version: number;
  }>;
  memoryGrowthSeries: Array<{
    date: string;
    episodic: number;
    semantic: number;
    procedural: number;
    total: number;
  }>;
  latencySeries: Array<{
    timestamp: string;
    latencyMs: number;
    model: string;
  }>;
}

export interface DashboardBootstrapPayload {
  settings: CortexSettings;
  metrics: SystemMetrics;
  ollama: OllamaStatus;
  services: ServiceProbe[];
  controller: ControllerState;
  minecraft: MinecraftWorldState;
  learning: LearningSummary;
  goals: GoalRecord[];
  episodicMemories: EpisodicMemoryRecord[];
  semanticMemories: SemanticMemoryRecord[];
  proceduralSkills: ProceduralSkillRecord[];
  decisions: DecisionRecord[];
  conversations: ConversationMessage[];
  events: CognitiveEvent[];
}
