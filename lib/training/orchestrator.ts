import crypto from 'node:crypto';
import os from 'node:os';
import {
  appendServiceLog,
  buildTrainingMetricsSummary,
  getDataDirectory,
  listEmergencyEvents,
  listGoals,
  listServiceLogs,
  loadControllerState,
  loadSettings,
  loadTrainingConfig,
  loadTrainingRunState,
  loadWindowsStartupSettings,
  appendCognitiveEvent,
  recordEmergencyEvent,
  saveControllerState,
  saveTrainingConfig,
  saveTrainingRunState,
  saveWindowsStartupSettings,
  verifySqliteIntegrity,
} from '@/lib/db/sqlite';
import { transitionControllerStatus } from '@/lib/cognitive/controller';
import { probeOllama } from '@/lib/ollama/client';
import { validateLoopbackHttpUrl } from '@/lib/config/defaults';
import {
  canEnterRunningState,
  createInitialStartupStages,
  decideServiceStartAction,
  SERVICE_DEPENDENCY_GRAPH,
} from '@/lib/training/service-graph';
import type {
  ManagedServiceId,
  ManagedServiceState,
  StartupStageId,
  StartupStageRecord,
  TrainingConfig,
  TrainingRunState,
  TrainingStatusPayload,
  WindowsStartupSettings,
} from '@/lib/training/types';

async function probeLoopbackWorker(
  rawUrl: string,
  timeoutMs = 1500,
): Promise<{ healthy: boolean; latencyMs: number | null; detail: string }> {
  const check = validateLoopbackHttpUrl(rawUrl);
  if (!check.valid || !check.normalizedUrl) {
    return {
      healthy: false,
      latencyMs: null,
      detail: check.error || 'Endpoint must be loopback HTTP.',
    };
  }
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${check.normalizedUrl}/health`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    return {
      healthy: res.ok,
      latencyMs: Date.now() - start,
      detail: res.ok ? 'Health endpoint responded OK.' : `Worker responded HTTP ${res.status}.`,
    };
  } catch {
    return {
      healthy: false,
      latencyMs: null,
      detail: 'No local worker listening on loopback endpoint.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function metaFor(id: ManagedServiceId) {
  const node = SERVICE_DEPENDENCY_GRAPH.find((n) => n.id === id)!;
  return node;
}

export async function inspectManagedServices(): Promise<ManagedServiceState[]> {
  const now = new Date().toISOString();
  const settings = loadSettings();
  const config = loadTrainingConfig();
  const controller = loadControllerState();
  const dbCheck = verifySqliteIntegrity();
  const ollama = await probeOllama(settings.ollamaBaseUrl, 1200);
  const [mcProbe, rlProbe] = await Promise.all([
    probeLoopbackWorker(settings.minecraftWorkerUrl, 1200),
    probeLoopbackWorker(settings.pythonWorkerUrl, 1200),
  ]);

  const sqliteMeta = metaFor('sqlite');
  const ollamaMeta = metaFor('ollama');
  const cogMeta = metaFor('cognitive_engine');
  const mcMeta = metaFor('minecraft_worker');
  const rlMeta = metaFor('learning_worker');

  const hasSelectedModel =
    ollama.reachable &&
    Boolean(settings.activeReasoningModel) &&
    ollama.models.some((m) => m.name === settings.activeReasoningModel);

  const cogHealthy = dbCheck.ok && ollama.reachable && controller.status !== 'emergency_stopped';
  const cogStatus: ManagedServiceState['status'] =
    controller.status === 'emergency_stopped'
      ? 'stopped'
      : controller.status === 'running'
        ? 'running'
        : controller.status === 'paused'
          ? 'paused'
          : cogHealthy
            ? 'ready'
            : 'offline';

  return [
    {
      id: 'sqlite',
      name: 'SQLite Database',
      endpoint: getDataDirectory(),
      requiredForCore: sqliteMeta.requiredForCore,
      ownership: 'cortex_managed',
      status: dbCheck.ok ? 'ready' : 'error',
      healthy: dbCheck.ok,
      reusedExisting: dbCheck.ok,
      pid: process.pid,
      latencyMs: null,
      retryCount: 0,
      maxRetries: sqliteMeta.maxRetries,
      startupTimeoutMs: sqliteMeta.startupTimeoutMs,
      shutdownTimeoutMs: sqliteMeta.shutdownTimeoutMs,
      detail: dbCheck.detail,
      lastCheckedAt: now,
    },
    {
      id: 'ollama',
      name: 'Ollama',
      endpoint: settings.ollamaBaseUrl,
      requiredForCore: ollamaMeta.requiredForCore,
      ownership: ollama.reachable ? 'external_reused' : 'unmanaged',
      status: ollama.reachable ? 'running' : 'offline',
      healthy: ollama.reachable,
      reusedExisting: ollama.reachable,
      pid: null,
      latencyMs: ollama.latencyMs,
      retryCount: 0,
      maxRetries: ollamaMeta.maxRetries,
      startupTimeoutMs: ollamaMeta.startupTimeoutMs,
      shutdownTimeoutMs: ollamaMeta.shutdownTimeoutMs,
      detail: ollama.reachable
        ? hasSelectedModel
          ? `Connected · ${settings.activeReasoningModel} available (${ollama.models.length} local model${ollama.models.length === 1 ? '' : 's'}).`
          : `Connected · ${ollama.models.length} model${ollama.models.length === 1 ? '' : 's'} found (select active model in Models).`
        : 'Ollama not reachable on localhost. Start Ollama locally or use Tauri desktop host.',
      lastCheckedAt: now,
    },
    {
      id: 'cognitive_engine',
      name: 'Cognitive engine',
      endpoint: 'in-process',
      requiredForCore: cogMeta.requiredForCore,
      ownership: 'cortex_managed',
      status: cogStatus,
      healthy: cogHealthy,
      reusedExisting: true,
      pid: process.pid,
      latencyMs: null,
      retryCount: 0,
      maxRetries: cogMeta.maxRetries,
      startupTimeoutMs: cogMeta.startupTimeoutMs,
      shutdownTimeoutMs: cogMeta.shutdownTimeoutMs,
      detail:
        controller.status === 'emergency_stopped'
          ? 'Blocked by Emergency Stop until explicitly reset.'
          : ollama.reachable
            ? `Phase ${controller.phase} · ${controller.mode} mode · local inference ready.`
            : 'Waiting for local Ollama service before enabling reasoning cycles.',
      lastCheckedAt: now,
    },
    {
      id: 'minecraft_worker',
      name: 'Minecraft worker',
      endpoint: settings.minecraftWorkerUrl,
      requiredForCore: mcMeta.requiredForCore,
      ownership: mcProbe.healthy ? 'external_reused' : 'unmanaged',
      status: mcProbe.healthy
        ? config.minecraftAuthorizedToConnect
          ? 'connected'
          : 'ready'
        : config.minecraftEnabled
          ? 'offline'
          : 'not_configured',
      healthy: mcProbe.healthy,
      reusedExisting: mcProbe.healthy,
      pid: null,
      latencyMs: mcProbe.latencyMs,
      retryCount: 0,
      maxRetries: mcMeta.maxRetries,
      startupTimeoutMs: mcMeta.startupTimeoutMs,
      shutdownTimeoutMs: mcMeta.shutdownTimeoutMs,
      detail: mcProbe.healthy
        ? config.minecraftAuthorizedToConnect
          ? 'Local Mineflayer worker online and authorized for server connection.'
          : 'Local Mineflayer worker online (awaiting explicit server authorization).'
        : config.minecraftEnabled
          ? 'Minecraft worker enabled in config but not listening on loopback yet.'
          : 'Optional integration disabled. Core AI runs without Minecraft.',
      lastCheckedAt: now,
    },
    {
      id: 'learning_worker',
      name: 'Learning worker',
      endpoint: settings.pythonWorkerUrl,
      requiredForCore: rlMeta.requiredForCore,
      ownership: rlProbe.healthy ? 'external_reused' : 'unmanaged',
      status: rlProbe.healthy
        ? 'ready'
        : config.reinforcementLearningEnabled || config.learningMode === 'reinforcement_learning'
          ? 'offline'
          : 'not_configured',
      healthy: rlProbe.healthy,
      reusedExisting: rlProbe.healthy,
      pid: null,
      latencyMs: rlProbe.latencyMs,
      retryCount: 0,
      maxRetries: rlMeta.maxRetries,
      startupTimeoutMs: rlMeta.startupTimeoutMs,
      shutdownTimeoutMs: rlMeta.shutdownTimeoutMs,
      detail: rlProbe.healthy
        ? 'Python RL worker health check passed.'
        : config.reinforcementLearningEnabled || config.learningMode === 'reinforcement_learning'
          ? 'RL worker requested but not listening on loopback endpoint.'
          : 'Optional PyTorch/Gymnasium worker not enabled.',
      lastCheckedAt: now,
    },
  ];
}

function updateStage(
  stages: StartupStageRecord[],
  id: StartupStageId,
  patch: Partial<StartupStageRecord>,
): StartupStageRecord[] {
  return stages.map((s) => (s.id === id ? { ...s, ...patch } : s));
}

export async function getTrainingStatusPayload(): Promise<TrainingStatusPayload> {
  const config = loadTrainingConfig();
  const run = loadTrainingRunState();
  const services = await inspectManagedServices();
  const updatedRun: TrainingRunState = {
    ...run,
    services,
    updatedAt: new Date().toISOString(),
  };

  return {
    run: updatedRun,
    config,
    windowsStartup: loadWindowsStartupSettings(),
    metrics: buildTrainingMetricsSummary(),
    logs: listServiceLogs(80),
    emergencyEvents: listEmergencyEvents(25),
  };
}

export async function runStartTrainingSequence(): Promise<TrainingStatusPayload> {
  const config = loadTrainingConfig();
  const settings = loadSettings();
  const controller = loadControllerState();

  if (controller.status === 'emergency_stopped') {
    const blocked: TrainingRunState = {
      ...loadTrainingRunState(),
      status: 'emergency_stopped',
      lastVerdictMessage:
        'Emergency Stop is active. Reset the emergency latch before starting training.',
      currentTask: 'Emergency Stop Active',
      currentAction: 'Blocked',
      updatedAt: new Date().toISOString(),
    };
    saveTrainingRunState(blocked);
    appendServiceLog({
      service: 'orchestrator',
      level: 'warn',
      message: 'Blocked START TRAINING because Emergency Stop lock is active.',
    });
    return getTrainingStatusPayload();
  }

  const runId = crypto.randomUUID();
  const now = () => new Date().toISOString();
  let stages = createInitialStartupStages();

  const runState: TrainingRunState = {
    status: 'starting',
    activeRunId: runId,
    startedAt: now(),
    pausedAt: null,
    stoppedAt: null,
    lastVerdictMessage: 'Executing local startup verification sequence...',
    currentStageId: 'system_inspection',
    currentTask: 'Inspecting host resources and local services',
    currentAction: 'Startup check',
    activeLearningMode: config.learningMode,
    rlActuallyActive: false,
    llmWeightsTraining: false,
    stages,
    services: [],
    updatedAt: now(),
  };
  saveTrainingRunState(runState);
  appendServiceLog({
    service: 'orchestrator',
    level: 'info',
    message: `START TRAINING initiated (mode: ${config.learningMode}).`,
  });

  // Stage 1: System inspection
  const freeMemGb = (os.freemem() / (1024 * 1024 * 1024)).toFixed(1);
  const totalMemGb = (os.totalmem() / (1024 * 1024 * 1024)).toFixed(1);
  stages = updateStage(stages, 'system_inspection', {
    status: 'passed',
    startedAt: now(),
    completedAt: now(),
    detail: `Host ${os.platform()} (${os.arch()}), ${os.cpus().length} cores, ${freeMemGb} GB free / ${totalMemGb} GB total RAM.`,
  });

  // Stage 2: Database initialization & integrity check
  const dbCheck = verifySqliteIntegrity();
  stages = updateStage(stages, 'database_init', {
    status: dbCheck.ok ? 'reused' : 'failed',
    startedAt: now(),
    completedAt: now(),
    detail: dbCheck.ok
      ? `Reused existing SQLite database (${dbCheck.detail}). No data reset.`
      : `SQLite integrity check failed: ${dbCheck.detail}`,
  });
  appendServiceLog({
    service: 'sqlite',
    level: dbCheck.ok ? 'info' : 'error',
    message: dbCheck.ok
      ? 'SQLite integrity verified; existing memories and goals preserved.'
      : `SQLite error: ${dbCheck.detail}`,
  });

  // Stage 3: Verify / reuse Ollama
  const ollama = await probeOllama(settings.ollamaBaseUrl, 1500);
  const ollamaAction = decideServiceStartAction(ollama.reachable, false);
  const modelReady =
    ollama.reachable &&
    ollama.models.length > 0 &&
    (!settings.activeReasoningModel ||
      ollama.models.some((m) => m.name === settings.activeReasoningModel));

  stages = updateStage(stages, 'ollama_start', {
    status: ollama.reachable ? (modelReady ? 'reused' : 'warning') : 'failed',
    startedAt: now(),
    completedAt: now(),
    detail: ollama.reachable
      ? ollamaAction === 'reuse_existing'
        ? modelReady
          ? `Reused running Ollama at ${settings.ollamaBaseUrl} (${ollama.models.length} local model${ollama.models.length === 1 ? '' : 's'}).`
          : `Ollama is running, but selected model "${settings.activeReasoningModel || 'none'}" is not installed yet.`
        : 'Ollama started.'
      : 'Ollama is not reachable on http://127.0.0.1:11434. Web workbench cannot spawn Windows binaries; start Ollama locally or use the Tauri 2 desktop host.',
  });
  appendServiceLog({
    service: 'ollama',
    level: ollama.reachable ? (modelReady ? 'info' : 'warn') : 'error',
    message: ollama.reachable
      ? `Reused running Ollama endpoint (${ollama.latencyMs ?? 0} ms).`
      : 'Ollama unavailable on loopback. No cloud fallback will be used.',
  });

  // Stage 4: Cognitive Engine
  const cogReady = dbCheck.ok && ollama.reachable;
  stages = updateStage(stages, 'cognitive_engine', {
    status: cogReady ? 'passed' : 'warning',
    startedAt: now(),
    completedAt: now(),
    detail: cogReady
      ? '8-phase cognitive loop initialized with local SQLite memory and active Ollama inference.'
      : 'Cognitive loop held in safe standby until Ollama is reachable.',
  });

  // Stage 5: Minecraft worker (optional)
  const mcProbe = await probeLoopbackWorker(settings.minecraftWorkerUrl, 1200);
  stages = updateStage(stages, 'minecraft_worker', {
    status: mcProbe.healthy
      ? 'reused'
      : config.minecraftEnabled
        ? 'warning'
        : 'skipped',
    startedAt: now(),
    completedAt: now(),
    detail: mcProbe.healthy
      ? config.minecraftAuthorizedToConnect
        ? 'Reused healthy local Mineflayer worker (server connection authorized).'
        : 'Mineflayer worker online; server auto-connect remains disabled until authorized.'
      : config.minecraftEnabled
        ? 'Minecraft worker not running yet. Core AI startup continues without it.'
        : 'Minecraft integration disabled. Skipped safely.',
  });

  // Stage 6: Learning worker (optional)
  const rlProbe = await probeLoopbackWorker(settings.pythonWorkerUrl, 1200);
  const rlRequested =
    config.reinforcementLearningEnabled || config.learningMode === 'reinforcement_learning';
  stages = updateStage(stages, 'learning_worker', {
    status: rlProbe.healthy ? 'reused' : rlRequested ? 'warning' : 'skipped',
    startedAt: now(),
    completedAt: now(),
    detail: rlProbe.healthy
      ? 'Reused healthy local Python RL worker.'
      : rlRequested
        ? 'Python RL worker not reachable on loopback. Reinforcement learning will NOT be marked active.'
        : 'Optional Python RL worker not requested. Experience/skill learning operates locally in SQLite.',
  });

  // Stage 7: Verify links across managed services
  const services = await inspectManagedServices();
  const gate = canEnterRunningState(services);
  stages = updateStage(stages, 'component_connect', {
    status: gate.allowed ? 'passed' : 'failed',
    startedAt: now(),
    completedAt: now(),
    detail: gate.allowed
      ? 'All required core local links verified (SQLite, Ollama, Cognitive Engine).'
      : `Required core service(s) offline: ${gate.blockingServices.join(', ')}.`,
  });

  // Stage 8: Activate autonomous controller ONLY when required checks pass
  const activeGoals = listGoals().filter((g) => g.status === 'active');
  if (gate.allowed) {
    const nextController = {
      ...controller,
      status: transitionControllerStatus(controller.status, 'start'),
      mode: settings.operatingMode,
      activeObjective: activeGoals[0]?.title || controller.activeObjective,
    };
    saveControllerState(nextController);
    appendCognitiveEvent({
      phase: nextController.phase,
      module: 'orchestrator',
      summary: 'Training session started',
      detail: `Started local ${config.learningMode.replace('_', ' ')} loop (RL worker active: ${rlProbe.healthy && rlRequested}). LLM weights are NOT being fine-tuned.`,
      severity: 'info',
    });
    stages = updateStage(stages, 'autonomous_start', {
      status: 'passed',
      startedAt: now(),
      completedAt: now(),
      detail: `Autonomous controller entered RUNNING state (${activeGoals.length} active goal${activeGoals.length === 1 ? '' : 's'}).`,
    });
    saveTrainingRunState({
      ...runState,
      status: 'running',
      currentStageId: null,
      currentTask: activeGoals[0]?.title || 'Observing local state',
      currentAction:
        rlProbe.healthy && rlRequested
          ? 'Reinforcement learning episode'
          : config.learningMode === 'skill_learning'
            ? 'Skill evaluation cycle'
            : 'Experience collection loop',
      rlActuallyActive: rlProbe.healthy && rlRequested,
      lastVerdictMessage: 'All required local services verified and active.',
      stages,
      services,
      updatedAt: now(),
    });
    appendServiceLog({
      service: 'cognitive_engine',
      level: 'info',
      message: 'Entered RUNNING state after passing all required health checks.',
    });
  } else {
    stages = updateStage(stages, 'autonomous_start', {
      status: 'failed',
      startedAt: now(),
      completedAt: now(),
      detail:
        'Autonomous controller remained stopped because required local services failed health checks.',
    });
    const nextVerdict = `Startup halted: ${gate.blockingServices.join(', ')} unavailable. Start Ollama locally (or run via the Windows Tauri 2 app) and press START TRAINING again.`;
    saveTrainingRunState({
      ...runState,
      status: 'failed',
      currentStageId: null,
      currentTask: 'Waiting for required local services',
      currentAction: 'None',
      rlActuallyActive: false,
      lastVerdictMessage: nextVerdict,
      stages,
      services,
      updatedAt: now(),
    });
    appendServiceLog({
      service: 'orchestrator',
      level: 'warn',
      message: nextVerdict,
    });
  }

  return getTrainingStatusPayload();
}

export async function pauseTraining(): Promise<TrainingStatusPayload> {
  const now = new Date().toISOString();
  const controller = loadControllerState();
  const run = loadTrainingRunState();

  if (controller.status === 'emergency_stopped') {
    return getTrainingStatusPayload();
  }

  saveControllerState({
    ...controller,
    status: transitionControllerStatus(controller.status, 'pause'),
  });
  saveTrainingRunState({
    ...run,
    status: 'paused',
    pausedAt: now,
    currentTask: 'Paused (state and working memory preserved)',
    currentAction: 'Paused',
    rlActuallyActive: false,
    lastVerdictMessage: 'Autonomous actions paused. Essential local services remain available.',
    updatedAt: now,
  });
  appendServiceLog({
    service: 'orchestrator',
    level: 'info',
    message: 'Training paused; working memory, goals, and checkpoints preserved.',
  });
  appendCognitiveEvent({
    phase: controller.phase,
    module: 'orchestrator',
    summary: 'Training paused',
    detail: 'Paused autonomous actions and preserved current local state.',
    severity: 'info',
  });
  return getTrainingStatusPayload();
}

export async function resumeTraining(): Promise<TrainingStatusPayload> {
  const services = await inspectManagedServices();
  const gate = canEnterRunningState(services);
  const controller = loadControllerState();
  const run = loadTrainingRunState();
  const now = new Date().toISOString();

  if (controller.status === 'emergency_stopped') {
    return getTrainingStatusPayload();
  }

  if (!gate.allowed) {
    saveTrainingRunState({
      ...run,
      status: 'paused',
      lastVerdictMessage: `Cannot resume yet: required service(s) offline (${gate.blockingServices.join(', ')}).`,
      updatedAt: now,
    });
    appendServiceLog({
      service: 'orchestrator',
      level: 'warn',
      message: `Resume blocked: ${gate.blockingServices.join(', ')} unhealthy.`,
    });
    return getTrainingStatusPayload();
  }

  saveControllerState({
    ...controller,
    status: transitionControllerStatus(controller.status, 'resume'),
  });
  const config = loadTrainingConfig();
  const rlSvc = services.find((s) => s.id === 'learning_worker');
  saveTrainingRunState({
    ...run,
    status: 'running',
    pausedAt: null,
    currentTask: 'Resumed autonomous loop',
    currentAction: 'Active',
    rlActuallyActive: Boolean(
      rlSvc?.healthy &&
        (config.reinforcementLearningEnabled || config.learningMode === 'reinforcement_learning'),
    ),
    lastVerdictMessage: 'All required services healthy. Training resumed.',
    updatedAt: now,
  });
  appendServiceLog({
    service: 'orchestrator',
    level: 'info',
    message: 'Training resumed after health check verification.',
  });
  return getTrainingStatusPayload();
}

export async function stopTraining(): Promise<TrainingStatusPayload> {
  const now = new Date().toISOString();
  const controller = loadControllerState();
  const run = loadTrainingRunState();
  const config = loadTrainingConfig();

  if (controller.status !== 'emergency_stopped') {
    saveControllerState({
      ...controller,
      status: transitionControllerStatus(controller.status, 'stop'),
    });
  }

  saveTrainingRunState({
    ...run,
    status: 'stopped',
    stoppedAt: now,
    currentTask: 'Stopped cleanly',
    currentAction: 'None',
    rlActuallyActive: false,
    lastVerdictMessage: config.allowExternalOllamaStopOnExit
      ? 'Training stopped and state saved. Note: stopping an external Ollama daemon requires native Tauri desktop mode.'
      : 'Training stopped and state saved. Externally managed Ollama service left running.',
    updatedAt: now,
  });
  appendServiceLog({
    service: 'orchestrator',
    level: 'info',
    message: 'Training stopped cleanly. State preserved in SQLite.',
  });
  appendCognitiveEvent({
    phase: controller.phase,
    module: 'orchestrator',
    summary: 'Training stopped',
    detail: 'Stopped autonomous reasoning cycles and saved local state.',
    severity: 'info',
  });
  return getTrainingStatusPayload();
}

export async function triggerEmergencyStop(reason = 'Operator pressed Emergency Stop'): Promise<TrainingStatusPayload> {
  const now = new Date().toISOString();
  const controller = loadControllerState();
  const run = loadTrainingRunState();

  const nextController = {
    ...controller,
    status: transitionControllerStatus(controller.status, 'emergency_stop'),
  };
  saveControllerState(nextController);

  const event = recordEmergencyEvent({
    reason,
    previousStatus: run.status,
    cancelledQueuedTasks: controller.workingMemory.length,
  });

  saveTrainingRunState({
    ...run,
    status: 'emergency_stopped',
    stoppedAt: now,
    currentTask: 'EMERGENCY STOP ENGAGED',
    currentAction: 'All AI actions blocked immediately',
    rlActuallyActive: false,
    lastVerdictMessage: `Emergency Stop engaged (${event.timestamp.slice(11, 19)} UTC). Reset required before restarting.`,
    updatedAt: now,
  });

  appendServiceLog({
    service: 'orchestrator',
    level: 'error',
    message: `EMERGENCY STOP triggered: ${reason}.`,
  });
  appendCognitiveEvent({
    phase: controller.phase,
    module: 'safety',
    summary: 'Emergency stop engaged',
    detail: `${reason}. All autonomous actions blocked immediately; database preserved.`,
    severity: 'error',
  });
  return getTrainingStatusPayload();
}

export async function resetEmergencyStop(): Promise<TrainingStatusPayload> {
  const now = new Date().toISOString();
  const controller = loadControllerState();
  const run = loadTrainingRunState();

  saveControllerState({
    ...controller,
    status: transitionControllerStatus(controller.status, 'reset'),
  });
  saveTrainingRunState({
    ...run,
    status: 'idle',
    currentTask: 'Idle',
    currentAction: 'None',
    lastVerdictMessage: 'Emergency latch cleared. Ready to verify services and start training.',
    updatedAt: now,
  });
  appendServiceLog({
    service: 'orchestrator',
    level: 'info',
    message: 'Emergency stop latch cleared by operator.',
  });
  return getTrainingStatusPayload();
}

export function updateTrainingConfig(patch: Partial<TrainingConfig>): TrainingConfig {
  const current = loadTrainingConfig();
  const next: TrainingConfig = {
    ...current,
    ...patch,
    // Normal training config can never silently enable LLM weight fine-tuning.
    llmFineTuningAuthorized: false,
    updatedAt: new Date().toISOString(),
  };
  return saveTrainingConfig(next);
}

export function updateWindowsStartupSettings(
  patch: Partial<WindowsStartupSettings>,
): WindowsStartupSettings {
  const current = loadWindowsStartupSettings();
  return saveWindowsStartupSettings({
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}
