import type {
  LearningMode,
  ManagedServiceId,
  ManagedServiceState,
  StartupStageId,
  StartupStageRecord,
  TrainingConfig,
  TrainingRunState,
  WindowsStartupSettings,
} from '@/lib/training/types';

export interface ServiceDependencyNode {
  id: ManagedServiceId;
  dependsOn: ManagedServiceId[];
  requiredForCore: boolean;
  startupTimeoutMs: number;
  shutdownTimeoutMs: number;
  maxRetries: number;
}

/**
 * Deterministic startup dependency graph:
 * SQLite → Ollama → Cognitive Engine → (Minecraft Worker, Learning Worker) → Autonomous Controller
 */
export const SERVICE_DEPENDENCY_GRAPH: ServiceDependencyNode[] = [
  {
    id: 'sqlite',
    dependsOn: [],
    requiredForCore: true,
    startupTimeoutMs: 5000,
    shutdownTimeoutMs: 3000,
    maxRetries: 2,
  },
  {
    id: 'ollama',
    dependsOn: ['sqlite'],
    requiredForCore: true,
    startupTimeoutMs: 15000,
    shutdownTimeoutMs: 5000,
    maxRetries: 3,
  },
  {
    id: 'cognitive_engine',
    dependsOn: ['sqlite', 'ollama'],
    requiredForCore: true,
    startupTimeoutMs: 8000,
    shutdownTimeoutMs: 5000,
    maxRetries: 2,
  },
  {
    id: 'minecraft_worker',
    dependsOn: ['cognitive_engine'],
    requiredForCore: false,
    startupTimeoutMs: 12000,
    shutdownTimeoutMs: 5000,
    maxRetries: 2,
  },
  {
    id: 'learning_worker',
    dependsOn: ['cognitive_engine'],
    requiredForCore: false,
    startupTimeoutMs: 15000,
    shutdownTimeoutMs: 5000,
    maxRetries: 2,
  },
];

export const LEARNING_MODE_CATALOG: Record<
  LearningMode,
  { label: string; short: string; description: string; requiresPythonWorker: boolean }
> = {
  experience_based: {
    label: 'Experience-Based Learning',
    short: 'Experience',
    description:
      'Records observations, actions, and outcomes into local SQLite memory to improve future planning. Does not modify LLM weights.',
    requiresPythonWorker: false,
  },
  skill_learning: {
    label: 'Skill Learning',
    short: 'Skills',
    description:
      'Builds and refines structured procedural skills stored in SQLite, tracking attempts and verified outcomes. Does not modify LLM weights.',
    requiresPythonWorker: false,
  },
  reinforcement_learning: {
    label: 'Reinforcement Learning (RL Worker)',
    short: 'RL Worker',
    description:
      'Requires an active local Python PyTorch/Gymnasium worker. Collects rewards, runs policy updates, and saves checkpoints. Does not fine-tune the LLM.',
    requiresPythonWorker: true,
  },
};

export function createDefaultTrainingConfig(): TrainingConfig {
  return {
    learningMode: 'experience_based',
    minecraftEnabled: false,
    minecraftAuthorizedToConnect: false,
    minecraftAutoReconnect: false,
    reinforcementLearningEnabled: false,
    experienceCollectionEnabled: true,
    backgroundReflectionEnabled: true,
    allowExternalOllamaStopOnExit: false,
    maxDurationMinutes: 60,
    checkpointIntervalMinutes: 10,
    maxRamPercent: 85,
    llmFineTuningAuthorized: false,
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultWindowsStartupSettings(): WindowsStartupSettings {
  return {
    startAppOnLogin: false,
    startServicesOnLogin: false,
    resumePreviousSession: false,
    autoCheckUpdates: false,
    updatedAt: new Date().toISOString(),
  };
}

export function createInitialStartupStages(): StartupStageRecord[] {
  const defs: Array<{ id: StartupStageId; label: string; requiredForCore: boolean }> = [
    { id: 'system_inspection', label: 'System inspection', requiredForCore: true },
    { id: 'database_init', label: 'Initialize database', requiredForCore: true },
    { id: 'ollama_start', label: 'Verify or start Ollama', requiredForCore: true },
    { id: 'cognitive_engine', label: 'Initialize cognitive engine', requiredForCore: true },
    { id: 'minecraft_worker', label: 'Check Minecraft worker', requiredForCore: false },
    { id: 'learning_worker', label: 'Check Python learning worker', requiredForCore: false },
    { id: 'component_connect', label: 'Verify component links', requiredForCore: true },
    { id: 'autonomous_start', label: 'Activate autonomous controller', requiredForCore: true },
  ];
  return defs.map((d, i) => ({
    id: d.id,
    order: i + 1,
    label: d.label,
    requiredForCore: d.requiredForCore,
    status: 'waiting',
    detail: 'Pending startup sequence.',
    startedAt: null,
    completedAt: null,
  }));
}

export function createInitialTrainingRunState(
  config: TrainingConfig = createDefaultTrainingConfig(),
): TrainingRunState {
  return {
    status: 'idle',
    activeRunId: null,
    startedAt: null,
    pausedAt: null,
    stoppedAt: null,
    lastVerdictMessage: 'Ready to run startup checks and initialize local services.',
    currentStageId: null,
    currentTask: 'Idle',
    currentAction: 'None',
    activeLearningMode: config.learningMode,
    rlActuallyActive: false,
    llmWeightsTraining: false,
    stages: createInitialStartupStages(),
    services: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Returns topological startup order from SERVICE_DEPENDENCY_GRAPH.
 */
export function resolveStartupOrder(): ManagedServiceId[] {
  const visited = new Set<ManagedServiceId>();
  const order: ManagedServiceId[] = [];
  const map = new Map(SERVICE_DEPENDENCY_GRAPH.map((n) => [n.id, n]));

  function visit(id: ManagedServiceId) {
    if (visited.has(id)) return;
    visited.add(id);
    const node = map.get(id);
    if (!node) return;
    for (const dep of node.dependsOn) {
      visit(dep);
    }
    order.push(id);
  }

  for (const node of SERVICE_DEPENDENCY_GRAPH) {
    visit(node.id);
  }
  return order;
}

/**
 * Bounded exponential backoff for crash recovery so services never loop forever.
 */
export function computeBackoffMs(retryAttempt: number, maxRetries: number): number | null {
  if (retryAttempt < 0 || retryAttempt >= maxRetries) {
    return null;
  }
  const base = 1000;
  return Math.min(30_000, base * Math.pow(2, retryAttempt));
}

/**
 * Duplicate-process prevention decision: reuse healthy existing instances instead of spawning duplicates.
 */
export function decideServiceStartAction(
  existingHealthy: boolean,
  existingBelongsToCortex: boolean,
): 'reuse_existing' | 'restart_existing' | 'spawn_new' {
  if (existingHealthy) return 'reuse_existing';
  if (existingBelongsToCortex) return 'restart_existing';
  return 'spawn_new';
}

/**
 * Evaluates whether the autonomous controller is honestly allowed to enter RUNNING state.
 */
export function canEnterRunningState(services: ManagedServiceState[]): {
  allowed: boolean;
  blockingServices: ManagedServiceId[];
} {
  const required = new Set(
    SERVICE_DEPENDENCY_GRAPH.filter((n) => n.requiredForCore).map((n) => n.id),
  );
  const blocking = services
    .filter((s) => required.has(s.id) && !s.healthy)
    .map((s) => s.id);
  return {
    allowed: blocking.length === 0,
    blockingServices: blocking,
  };
}
