import type {
  DiagnosticCheckResult,
  SetupCustomComponents,
  SetupLifecycleState,
  SetupPersistedState,
  SetupProfile,
  SetupReadinessVerdict,
  SetupStageId,
  SetupStageRecord,
} from '@/lib/setup/types';

export function buildDefaultCustomComponents(profile: SetupProfile): SetupCustomComponents {
  if (profile === 'minimal') {
    return {
      database: true,
      ollama: true,
      models: true,
      embeddings: false,
      minecraftWorker: false,
      learningWorker: false,
    };
  }
  return {
    database: true,
    ollama: true,
    models: true,
    embeddings: true,
    minecraftWorker: true,
    learningWorker: true,
  };
}

export function createInitialStages(): SetupStageRecord[] {
  return [
    {
      id: 'system_inspection',
      label: 'System inspection',
      description: 'Reads real CPU, RAM, disk space, GPU info, and OS compatibility.',
      requiredForCore: true,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to inspect host hardware.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'runtime_detection',
      label: 'Runtime detection',
      description: 'Checks installed Node.js, npm, Python, Git, Java, and Ollama binaries.',
      requiredForCore: true,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to detect installed runtimes.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'database_init',
      label: 'Database initialization',
      description: 'Creates local folders, verifies SQLite integrity, and creates a safe backup.',
      requiredForCore: true,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to initialize local database.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'ollama_setup',
      label: 'Ollama runtime check',
      description: 'Verifies local Ollama API at http://127.0.0.1:11434 and model discovery.',
      requiredForCore: true,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to verify Ollama service.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'model_selection',
      label: 'AI model selection',
      description: 'Matches an official quantized model profile to detected hardware.',
      requiredForCore: true,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to evaluate model profile.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'minecraft_worker',
      label: 'Minecraft integration',
      description: 'Prepares pinned Mineflayer worker manifest and checks localhost endpoint.',
      requiredForCore: false,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to configure Minecraft worker.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'learning_worker',
      label: 'Learning worker',
      description: 'Prepares isolated Python requirements manifest and checks worker endpoint.',
      requiredForCore: false,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to configure Python RL worker.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'service_config',
      label: 'Service configuration',
      description: 'Writes validated loopback-only runtime config and resource limits.',
      requiredForCore: true,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to generate configuration.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
    {
      id: 'system_verification',
      label: 'System verification',
      description: 'Runs live diagnostics across storage, cognitive loop, security, and workers.',
      requiredForCore: true,
      status: 'waiting',
      progressPercent: 0,
      message: 'Waiting to run diagnostics.',
      startedAt: null,
      completedAt: null,
      errorDetail: null,
      userImpact: null,
      recommendedAction: null,
    },
  ];
}

export function createInitialSetupState(): SetupPersistedState {
  const now = new Date().toISOString();
  return {
    lifecycleState: 'NOT_STARTED',
    profile: 'full',
    modelProfilePreference: 'auto',
    customComponents: buildDefaultCustomComponents('full'),
    overallProgressPercent: 0,
    currentStageId: null,
    currentTask: 'Ready to inspect your system and prepare Project Cortex locally.',
    lastCompletedStageId: null,
    startedAt: null,
    completedAt: null,
    updatedAt: now,
    readinessVerdict: 'SETUP_INCOMPLETE',
    stages: createInitialStages(),
    hardware: null,
    dependencies: [],
    modelRecommendation: null,
    diagnostics: [],
    warnings: [],
    errors: [],
    repairHistory: [],
    environmentNotice:
      'Running inside the local web workbench. Core inspection, SQLite setup, backups, config generation, diagnostics, and Ollama loopback checks run directly. Native Windows installer downloads require the Tauri 2 desktop host (src-tauri/).',
    canRunNativeInstall: false,
    backupPath: null,
  };
}

export function computeOverallProgress(stages: SetupStageRecord[]): number {
  if (stages.length === 0) return 0;
  let total = 0;
  for (const s of stages) {
    if (s.status === 'complete' || s.status === 'skipped' || s.status === 'warning') {
      total += 100;
    } else if (s.status === 'in_progress') {
      total += Math.max(0, Math.min(99, s.progressPercent));
    } else if (s.status === 'failed' || s.status === 'cancelled') {
      total += Math.max(0, Math.min(99, s.progressPercent));
    }
  }
  return Math.round(total / stages.length);
}

/**
 * Returns stage IDs that still need execution during a resumed run.
 * Never forces completed stages to re-run unnecessarily.
 */
export function getStagesToExecute(
  stages: SetupStageRecord[],
  resumeFromCheckpoint: boolean,
): SetupStageId[] {
  if (!resumeFromCheckpoint) {
    return stages.map((s) => s.id);
  }
  return stages
    .filter((s) => s.status !== 'complete' && s.status !== 'skipped')
    .map((s) => s.id);
}

export function computeReadinessVerdict(
  diagnostics: DiagnosticCheckResult[],
): SetupReadinessVerdict {
  if (diagnostics.length === 0) return 'SETUP_INCOMPLETE';

  const coreChecks = diagnostics.filter((d) => d.category === 'core' || d.category === 'security');
  const optionalChecks = diagnostics.filter((d) => d.category === 'integration');

  const coreFailed = coreChecks.some((d) => d.status === 'failed');
  if (coreFailed) return 'SETUP_INCOMPLETE';

  const coreWarnings = coreChecks.some((d) => d.status === 'warning' || d.status === 'not_configured');
  const optionalMissing = optionalChecks.some(
    (d) => d.status === 'failed' || d.status === 'warning' || d.status === 'not_configured',
  );

  if (coreWarnings) return 'SETUP_INCOMPLETE';
  if (optionalMissing) return 'READY_WITH_OPTIONAL_MISSING';
  return 'FULLY_READY';
}

export function deriveLifecycleStateFromDiagnostics(
  verdict: SetupReadinessVerdict,
  hasWarnings: boolean,
): SetupLifecycleState {
  if (verdict === 'FULLY_READY' && !hasWarnings) return 'COMPLETED';
  if (verdict === 'READY_WITH_OPTIONAL_MISSING' || verdict === 'CORE_READY') {
    return 'COMPLETED_WITH_WARNINGS';
  }
  return 'COMPLETED_WITH_WARNINGS';
}

export function computeResourceLimits(totalRamBytes: number): {
  recommendedWorkingMemoryCapacity: number;
  maxContextLength: number;
  pauseOptionalWorkersAtRamPercent: number;
} {
  const gb = totalRamBytes / (1024 * 1024 * 1024);
  if (gb < 8) {
    return {
      recommendedWorkingMemoryCapacity: 8,
      maxContextLength: 2048,
      pauseOptionalWorkersAtRamPercent: 80,
    };
  }
  if (gb < 16) {
    return {
      recommendedWorkingMemoryCapacity: 12,
      maxContextLength: 4096,
      pauseOptionalWorkersAtRamPercent: 85,
    };
  }
  return {
    recommendedWorkingMemoryCapacity: 16,
    maxContextLength: 8192,
    pauseOptionalWorkersAtRamPercent: 90,
  };
}
