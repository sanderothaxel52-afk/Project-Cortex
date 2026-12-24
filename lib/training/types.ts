export type LearningMode =
  | 'experience_based'
  | 'skill_learning'
  | 'reinforcement_learning';

export type ManagedServiceId =
  | 'sqlite'
  | 'ollama'
  | 'cognitive_engine'
  | 'minecraft_worker'
  | 'learning_worker';

export type ManagedServiceStatus =
  | 'running'
  | 'ready'
  | 'connected'
  | 'starting'
  | 'paused'
  | 'stopped'
  | 'offline'
  | 'not_configured'
  | 'error';

export type TrainingRunStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'paused'
  | 'stopping'
  | 'stopped'
  | 'emergency_stopped'
  | 'failed';

export type StartupStageId =
  | 'system_inspection'
  | 'database_init'
  | 'ollama_start'
  | 'cognitive_engine'
  | 'minecraft_worker'
  | 'learning_worker'
  | 'component_connect'
  | 'autonomous_start';

export type StartupStageStatus =
  | 'waiting'
  | 'running'
  | 'passed'
  | 'reused'
  | 'skipped'
  | 'warning'
  | 'failed';

export interface StartupStageRecord {
  id: StartupStageId;
  order: number;
  label: string;
  requiredForCore: boolean;
  status: StartupStageStatus;
  detail: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ManagedServiceState {
  id: ManagedServiceId;
  name: string;
  endpoint: string;
  requiredForCore: boolean;
  ownership: 'cortex_managed' | 'external_reused' | 'unmanaged';
  status: ManagedServiceStatus;
  healthy: boolean;
  reusedExisting: boolean;
  pid: number | null;
  latencyMs: number | null;
  retryCount: number;
  maxRetries: number;
  startupTimeoutMs: number;
  shutdownTimeoutMs: number;
  detail: string;
  lastCheckedAt: string;
}

export interface TrainingConfig {
  learningMode: LearningMode;
  minecraftEnabled: boolean;
  minecraftAuthorizedToConnect: boolean;
  minecraftAutoReconnect: boolean;
  reinforcementLearningEnabled: boolean;
  experienceCollectionEnabled: boolean;
  backgroundReflectionEnabled: boolean;
  allowExternalOllamaStopOnExit: boolean;
  maxDurationMinutes: number;
  checkpointIntervalMinutes: number;
  maxRamPercent: number;
  llmFineTuningAuthorized: false;
  updatedAt: string;
}

export interface WindowsStartupSettings {
  startAppOnLogin: boolean;
  startServicesOnLogin: boolean;
  resumePreviousSession: boolean;
  autoCheckUpdates: boolean;
  updatedAt: string;
}

export interface ServiceLogEntry {
  id: string;
  timestamp: string;
  service: ManagedServiceId | 'orchestrator';
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface EmergencyStopEvent {
  id: string;
  timestamp: string;
  reason: string;
  previousStatus: TrainingRunStatus;
  cancelledQueuedTasks: number;
}

export interface TrainingRunState {
  status: TrainingRunStatus;
  activeRunId: string | null;
  startedAt: string | null;
  pausedAt: string | null;
  stoppedAt: string | null;
  lastVerdictMessage: string;
  currentStageId: StartupStageId | null;
  currentTask: string;
  currentAction: string;
  activeLearningMode: LearningMode;
  rlActuallyActive: boolean;
  llmWeightsTraining: false;
  stages: StartupStageRecord[];
  services: ManagedServiceState[];
  updatedAt: string;
}

export interface TrainingMetricsSummary {
  totalExperiences: number;
  learningEpisodes: number;
  successfulTasks: number;
  failedTasks: number;
  averageReward: number | null;
  skillsCreated: number;
  skillsImproved: number;
  memoriesConsolidated: number;
  tokensGenerated: number | null;
  lastInferenceLatencyMs: number | null;
}

export interface TrainingStatusPayload {
  run: TrainingRunState;
  config: TrainingConfig;
  windowsStartup: WindowsStartupSettings;
  metrics: TrainingMetricsSummary;
  logs: ServiceLogEntry[];
  emergencyEvents: EmergencyStopEvent[];
}
