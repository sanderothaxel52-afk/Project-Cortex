export type SetupLifecycleState =
  | 'NOT_STARTED'
  | 'INSPECTING'
  | 'INSTALLING'
  | 'DOWNLOADING'
  | 'CONFIGURING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'COMPLETED_WITH_WARNINGS'
  | 'FAILED'
  | 'CANCELLED'
  | 'REPAIRING';

export type SetupProfile = 'minimal' | 'full' | 'custom';

export type ModelProfileTier = 'auto' | 'lightweight' | 'balanced' | 'advanced';

export type SetupReadinessVerdict =
  | 'FULLY_READY'
  | 'CORE_READY'
  | 'READY_WITH_OPTIONAL_MISSING'
  | 'SETUP_INCOMPLETE';

export type SetupStageId =
  | 'system_inspection'
  | 'runtime_detection'
  | 'database_init'
  | 'ollama_setup'
  | 'model_selection'
  | 'minecraft_worker'
  | 'learning_worker'
  | 'service_config'
  | 'system_verification';

export type StageStatus =
  | 'waiting'
  | 'in_progress'
  | 'complete'
  | 'warning'
  | 'failed'
  | 'skipped'
  | 'cancelled';

export interface SetupCustomComponents {
  database: boolean;
  ollama: boolean;
  models: boolean;
  embeddings: boolean;
  minecraftWorker: boolean;
  learningWorker: boolean;
}

export interface SetupStageRecord {
  id: SetupStageId;
  label: string;
  description: string;
  requiredForCore: boolean;
  status: StageStatus;
  progressPercent: number;
  message: string;
  startedAt: string | null;
  completedAt: string | null;
  errorDetail: string | null;
  userImpact: string | null;
  recommendedAction: string | null;
}

export interface SetupLogEntry {
  id: string;
  timestamp: string;
  stage: SetupStageId | 'system';
  level: 'info' | 'warn' | 'error';
  message: string;
  detail?: string;
}

export interface GpuInfo {
  vendor: 'nvidia' | 'amd' | 'intel' | 'unknown';
  model: string;
  vramBytes: number | null;
  driverVersion: string | null;
  detectionSource: string;
}

export interface HardwareReport {
  osPlatform: string;
  osRelease: string;
  osArch: string;
  windowsCompatible: boolean;
  compatibilityNote: string;
  cpuModel: string;
  cpuCores: number;
  totalRamBytes: number;
  availableRamBytes: number;
  diskTotalBytes: number | null;
  diskFreeBytes: number | null;
  dataDirectory: string;
  gpu: GpuInfo;
  internetStatus: 'unknown_offline_policy' | 'loopback_only';
  capturedAt: string;
}

export interface DependencyStatus {
  id: 'ollama' | 'node' | 'npm' | 'python' | 'git' | 'java';
  label: string;
  installed: boolean;
  version: string | null;
  compatible: boolean;
  running: boolean | null;
  requiredForCore: boolean;
  sourceUrl: string;
  notes: string;
}

export interface ModelRecommendation {
  tier: Exclude<ModelProfileTier, 'auto'>;
  reasoningModel: string;
  embeddingModel: string;
  parameterSize: string;
  quantization: string;
  estimatedRamBytes: number;
  recommendedContextLength: number;
  computeMode: 'gpu' | 'cpu';
  rationale: string;
  reusingInstalledModel: boolean;
  officialOllamaLibraryUrl: string;
}

export interface OfficialDownloadSource {
  id: string;
  name: string;
  versionSpec: string;
  url: string;
  license: string;
  purpose: string;
  required: boolean;
}

export interface DiagnosticCheckResult {
  id: string;
  category: 'core' | 'integration' | 'security';
  component: string;
  testName: string;
  status: 'passed' | 'warning' | 'failed' | 'not_configured';
  detail: string;
  latencyMs: number | null;
  checkedAt: string;
  autoRepairable: boolean;
}

export interface SetupPersistedState {
  lifecycleState: SetupLifecycleState;
  profile: SetupProfile;
  modelProfilePreference: ModelProfileTier;
  customComponents: SetupCustomComponents;
  overallProgressPercent: number;
  currentStageId: SetupStageId | null;
  currentTask: string;
  lastCompletedStageId: SetupStageId | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  readinessVerdict: SetupReadinessVerdict;
  stages: SetupStageRecord[];
  hardware: HardwareReport | null;
  dependencies: DependencyStatus[];
  modelRecommendation: ModelRecommendation | null;
  diagnostics: DiagnosticCheckResult[];
  warnings: string[];
  errors: string[];
  repairHistory: Array<{ timestamp: string; summary: string; fixedCount: number }>;
  environmentNotice: string;
  canRunNativeInstall: boolean;
  backupPath: string | null;
}

export interface SetupStatusPayload {
  state: SetupPersistedState;
  logs: SetupLogEntry[];
  officialSources: OfficialDownloadSource[];
  directories: Array<{ path: string; exists: boolean }>;
  setupCompleted: boolean;
}
