import fs from 'node:fs';
import {
  appendCognitiveEvent,
  appendSetupLog,
  createSqliteBackup,
  ensureCortexDirectoryLayout,
  getCortexDirectoryLayoutStatus,
  getDataDirectory,
  loadSettings,
  loadSetupState,
  recordDiagnosticRun,
  runSqliteReadWriteProbe,
  saveSettings,
  saveSetupState,
  verifySqliteIntegrity,
} from '@/lib/db/sqlite';
import { resolveConfinedPath } from '@/lib/config/paths';
import { validateLoopbackHttpUrl } from '@/lib/config/defaults';
import {
  computeLocalLexicalVector,
  cosineSimilarity,
  nextCognitivePhase,
} from '@/lib/cognitive/controller';
import { generateWithOllama, probeOllama } from '@/lib/ollama/client';
import { probeLoopbackWorker } from '@/lib/system/metrics';
import { inspectDependencies, inspectHardware } from '@/lib/setup/inspector';
import {
  OFFICIAL_DOWNLOAD_SOURCES,
  selectOptimalModelProfile,
} from '@/lib/setup/model-selector';
import {
  buildDefaultCustomComponents,
  computeOverallProgress,
  computeReadinessVerdict,
  computeResourceLimits,
  createInitialStages,
  deriveLifecycleStateFromDiagnostics,
  getStagesToExecute,
} from '@/lib/setup/state-machine';
import type {
  DiagnosticCheckResult,
  ModelProfileTier,
  SetupCustomComponents,
  SetupPersistedState,
  SetupProfile,
  SetupStageId,
  SetupStageRecord,
} from '@/lib/setup/types';

function updateStage(
  state: SetupPersistedState,
  id: SetupStageId,
  patch: Partial<SetupStageRecord>,
): SetupPersistedState {
  const stages = state.stages.map((s) => (s.id === id ? { ...s, ...patch } : s));
  return {
    ...state,
    stages,
    overallProgressPercent: computeOverallProgress(stages),
  };
}

function writeSafeJsonFile(relativePath: string, data: unknown): string {
  const fullPath = resolveConfinedPath(getDataDirectory(), relativePath);
  fs.writeFileSync(fullPath, JSON.stringify(data, null, 2), 'utf8');
  return fullPath;
}

function writeSafeTextFile(relativePath: string, content: string): string {
  const fullPath = resolveConfinedPath(getDataDirectory(), relativePath);
  fs.writeFileSync(fullPath, content, 'utf8');
  return fullPath;
}

function scaffoldMinecraftWorkerManifest(): string {
  return writeSafeJsonFile('workers/minecraft/package.json', {
    name: 'cortex-minecraft-worker',
    version: '0.1.0',
    private: true,
    description:
      'Independent local Mineflayer worker sidecar for Project Cortex (managed by Tauri 2 host on Windows 11).',
    main: 'worker.js',
    scripts: {
      start: 'node worker.js',
    },
    dependencies: {
      mineflayer: '4.23.0',
      'mineflayer-pathfinder': '2.4.5',
    },
  });
}

function scaffoldLearningWorkerManifest(computeMode: 'gpu' | 'cpu'): string {
  const header = [
    '# Project Cortex isolated Python RL worker dependencies',
    `# Detected target compute mode: ${computeMode.toUpperCase()}`,
    '# Install inside .cortex-data/workers/learning/.venv only',
    '',
  ];
  const packages = ['torch>=2.3.0', 'gymnasium>=0.29.1', 'numpy>=1.26.4', 'fastapi>=0.111.0', 'uvicorn>=0.30.0'];
  return writeSafeTextFile('workers/learning/requirements.txt', [...header, ...packages, ''].join('\n'));
}

export async function runSystemDiagnostics(): Promise<{
  verdict: SetupPersistedState['readinessVerdict'];
  results: DiagnosticCheckResult[];
}> {
  const settings = loadSettings();
  const checkedAt = new Date().toISOString();
  const results: DiagnosticCheckResult[] = [];

  // 1. Storage & directory check
  const dirs = getCortexDirectoryLayoutStatus();
  const missingDirs = dirs.filter((d) => !d.exists).length;
  const hw = await inspectHardware();
  const freeGb = hw.diskFreeBytes !== null ? hw.diskFreeBytes / (1024 * 1024 * 1024) : null;
  results.push({
    id: 'storage',
    category: 'core',
    component: 'Local Storage',
    testName: 'Directories and disk space',
    status:
      missingDirs > 0
        ? 'warning'
        : freeGb !== null && freeGb < 2
          ? 'warning'
          : 'passed',
    detail:
      missingDirs > 0
        ? `${missingDirs} application subdirectories missing (safe auto-repair available).`
        : freeGb !== null
          ? `All ${dirs.length} directories exist · ${freeGb.toFixed(1)} GB free disk space.`
          : `All ${dirs.length} directories exist.`,
    latencyMs: 0,
    checkedAt,
    autoRepairable: missingDirs > 0,
  });

  // 2. SQLite integrity + write/read probe
  const integrity = verifySqliteIntegrity();
  const rwProbe = runSqliteReadWriteProbe();
  results.push({
    id: 'sqlite',
    category: 'core',
    component: 'SQLite Database',
    testName: 'Integrity check & write/read probe',
    status: integrity.ok && rwProbe.ok ? 'passed' : 'failed',
    detail: `${integrity.detail} ${rwProbe.detail}`,
    latencyMs: rwProbe.latencyMs,
    checkedAt,
    autoRepairable: false,
  });

  // 3. Ollama API probe
  const ollama = await probeOllama(settings.ollamaBaseUrl, 1500);
  results.push({
    id: 'ollama',
    category: 'core',
    component: 'Ollama Runtime',
    testName: 'Loopback API & model discovery',
    status: ollama.reachable ? 'passed' : 'failed',
    detail: ollama.reachable
      ? `Responding at ${ollama.baseUrl} with ${ollama.models.length} local model(s).`
      : ollama.error || `Not reachable at ${settings.ollamaBaseUrl}.`,
    latencyMs: ollama.latencyMs,
    checkedAt,
    autoRepairable: false,
  });

  // 4. Local AI model real inference test (only if reachable & selected)
  if (ollama.reachable && settings.activeReasoningModel) {
    const t = await generateWithOllama(
      settings,
      [{ role: 'user', content: 'Respond with OK.' }],
      { modelOverride: settings.activeReasoningModel },
    );
    results.push({
      id: 'ai_model',
      category: 'core',
      component: 'Local AI Model',
      testName: `Inference test (${settings.activeReasoningModel})`,
      status: t.ok ? 'passed' : 'failed',
      detail: t.ok ? `Real local reply received in ${t.latencyMs ?? 0} ms.` : t.error || 'Inference failed.',
      latencyMs: t.latencyMs,
      checkedAt,
      autoRepairable: false,
    });
  } else {
    results.push({
      id: 'ai_model',
      category: 'core',
      component: 'Local AI Model',
      testName: 'Inference test',
      status: 'not_configured',
      detail: ollama.reachable
        ? 'Ollama is running, but no reasoning model is selected yet.'
        : 'Skipped because Ollama runtime is not reachable on localhost.',
      latencyMs: null,
      checkedAt,
      autoRepairable: false,
    });
  }

  // 5. Cognitive engine pure cycle test
  const cogStart = Date.now();
  const next = nextCognitivePhase('OBSERVE');
  results.push({
    id: 'cognitive_engine',
    category: 'core',
    component: 'Cognitive Engine',
    testName: 'State machine cycle transition',
    status: next === 'INTERPRET' ? 'passed' : 'failed',
    detail: 'Verified OBSERVE → INTERPRET deterministic loop transition.',
    latencyMs: Date.now() - cogStart,
    checkedAt,
    autoRepairable: false,
  });

  // 6. Memory & local vector similarity test
  const memStart = Date.now();
  const vA = computeLocalLexicalVector('iron pickaxe mining cave');
  const vB = computeLocalLexicalVector('mining iron ore inside cave');
  const vC = computeLocalLexicalVector('bread wheat oven baking');
  const simPass = cosineSimilarity(vA, vB) > cosineSimilarity(vA, vC);
  results.push({
    id: 'memory_vectors',
    category: 'core',
    component: 'Memory System',
    testName: 'Local lexical vector similarity',
    status: simPass ? 'passed' : 'failed',
    detail: simPass
      ? 'Hybrid lexical-vector ranking verified offline.'
      : 'Vector similarity ranking check failed.',
    latencyMs: Date.now() - memStart,
    checkedAt,
    autoRepairable: false,
  });

  // 7. Mineflayer worker probe (optional)
  const mcProbe = await probeLoopbackWorker(settings.minecraftWorkerUrl, 500);
  results.push({
    id: 'minecraft_worker',
    category: 'integration',
    component: 'Minecraft Worker',
    testName: 'Mineflayer loopback health endpoint',
    status: mcProbe.online ? 'passed' : 'not_configured',
    detail: mcProbe.online
      ? mcProbe.detail
      : 'Optional worker not running. Core AI remains operational without Minecraft.',
    latencyMs: mcProbe.latencyMs,
    checkedAt,
    autoRepairable: false,
  });

  // 8. Python RL worker probe (optional)
  const pyProbe = await probeLoopbackWorker(settings.pythonWorkerUrl, 500);
  results.push({
    id: 'learning_worker',
    category: 'integration',
    component: 'Python Learning Worker',
    testName: 'PyTorch/Gymnasium worker endpoint',
    status: pyProbe.online ? 'passed' : 'not_configured',
    detail: pyProbe.online
      ? pyProbe.detail
      : 'Optional RL worker not running. Core reasoning remains operational.',
    latencyMs: pyProbe.latencyMs,
    checkedAt,
    autoRepairable: false,
  });

  // 9. Loopback-only security verification
  const ollamaLoopback = validateLoopbackHttpUrl(settings.ollamaBaseUrl).valid;
  const mcLoopback = validateLoopbackHttpUrl(settings.minecraftWorkerUrl).valid;
  const pyLoopback = validateLoopbackHttpUrl(settings.pythonWorkerUrl).valid;
  const secOk = ollamaLoopback && mcLoopback && pyLoopback && settings.offlineLock;
  results.push({
    id: 'security_loopback',
    category: 'security',
    component: 'Local-Only Security',
    testName: 'Loopback endpoints & offline lock',
    status: secOk ? 'passed' : 'warning',
    detail: secOk
      ? 'Offline lock active. All service endpoints strictly bound to loopback.'
      : 'Offline lock disabled or non-loopback endpoint detected.',
    latencyMs: 0,
    checkedAt,
    autoRepairable: !settings.offlineLock,
  });

  const verdict = computeReadinessVerdict(results);
  recordDiagnosticRun(verdict, results);

  return { verdict, results };
}

export async function runSetupWorkflow(options: {
  profile?: SetupProfile;
  modelProfilePreference?: ModelProfileTier;
  customComponents?: SetupCustomComponents;
  resumeFromCheckpoint?: boolean;
}): Promise<SetupPersistedState> {
  let state = loadSetupState();
  const profile = options.profile ?? state.profile ?? 'full';
  const modelPref = options.modelProfilePreference ?? state.modelProfilePreference ?? 'auto';
  const custom =
    profile === 'custom' && options.customComponents
      ? options.customComponents
      : buildDefaultCustomComponents(profile);

  const resume = Boolean(options.resumeFromCheckpoint && state.lifecycleState !== 'NOT_STARTED');
  if (!resume) {
    state = {
      ...state,
      stages: createInitialStages(),
      warnings: [],
      errors: [],
      startedAt: new Date().toISOString(),
      completedAt: null,
      lastCompletedStageId: null,
    };
  }

  state = {
    ...state,
    profile,
    modelProfilePreference: modelPref,
    customComponents: custom,
    lifecycleState: 'INSPECTING',
    currentTask: 'Inspecting host hardware and installed runtimes...',
  };
  saveSetupState(state);
  appendSetupLog({
    stage: 'system',
    level: 'info',
    message: resume
      ? `Resuming Project Cortex setup (${profile} profile).`
      : `Starting Project Cortex setup (${profile} profile, model preference: ${modelPref}).`,
  });

  const settings = loadSettings();
  const stagesToRun = new Set<SetupStageId>(getStagesToExecute(state.stages, resume));

  let hardware = state.hardware;
  let dependencies = state.dependencies;
  let modelRec = state.modelRecommendation;

  const isCancelled = () => loadSetupState().lifecycleState === 'CANCELLED';

  // Stage 1: System inspection
  if (stagesToRun.has('system_inspection') && !isCancelled()) {
    const startIso = new Date().toISOString();
    state = updateStage(state, 'system_inspection', {
      status: 'in_progress',
      progressPercent: 40,
      startedAt: startIso,
      message: 'Reading CPU, RAM, disk space, and GPU info...',
    });
    saveSetupState(state);

    hardware = await inspectHardware();
    state = {
      ...state,
      hardware,
      lastCompletedStageId: 'system_inspection',
    };
    state = updateStage(state, 'system_inspection', {
      status: hardware.windowsCompatible ? 'complete' : 'warning',
      progressPercent: 100,
      completedAt: new Date().toISOString(),
      message: `${hardware.cpuCores} cores · ${(hardware.totalRamBytes / (1024 ** 3)).toFixed(1)} GB RAM · ${hardware.osPlatform} (${hardware.osArch})`,
      userImpact: hardware.windowsCompatible ? null : hardware.compatibilityNote,
    });
    if (!hardware.windowsCompatible) {
      state.warnings.push(hardware.compatibilityNote);
    }
    appendSetupLog({
      stage: 'system_inspection',
      level: hardware.windowsCompatible ? 'info' : 'warn',
      message: hardware.compatibilityNote,
      detail: `CPU: ${hardware.cpuModel} | GPU: ${hardware.gpu.model}`,
    });
    saveSetupState(state);
  }

  if (!hardware) hardware = await inspectHardware();

  // Stage 2: Runtime detection
  if (stagesToRun.has('runtime_detection') && !isCancelled()) {
    state = updateStage(state, 'runtime_detection', {
      status: 'in_progress',
      progressPercent: 35,
      startedAt: new Date().toISOString(),
      message: 'Checking installed Ollama, Node.js, npm, Python, Git, and Java...',
    });
    saveSetupState(state);

    dependencies = await inspectDependencies(settings.ollamaBaseUrl);
    const ollamaDep = dependencies.find((d) => d.id === 'ollama');
    const nodeDep = dependencies.find((d) => d.id === 'node');

    state = {
      ...state,
      dependencies,
      lastCompletedStageId: 'runtime_detection',
    };
    state = updateStage(state, 'runtime_detection', {
      status: nodeDep?.compatible && ollamaDep?.installed ? 'complete' : 'warning',
      progressPercent: 100,
      completedAt: new Date().toISOString(),
      message: `Detected ${dependencies.filter((d) => d.installed).length}/${dependencies.length} runtimes on PATH.`,
      userImpact: !ollamaDep?.installed
        ? 'Ollama is not installed on this host yet. Core database and workspace setup will still finish.'
        : null,
      recommendedAction: !ollamaDep?.installed
        ? 'Install Ollama from https://ollama.com/download/windows (or run inside the Tauri 2 Windows app).'
        : null,
    });
    appendSetupLog({
      stage: 'runtime_detection',
      level: ollamaDep?.installed ? 'info' : 'warn',
      message: `Runtime scan finished: ${dependencies.map((d) => `${d.label}=${d.installed ? d.version || 'ok' : 'missing'}`).join(', ')}.`,
    });
    saveSetupState(state);
  }

  // Stage 3: Database initialization & backup
  if (stagesToRun.has('database_init') && !isCancelled()) {
    state = { ...state, lifecycleState: 'CONFIGURING', currentTask: 'Initializing local SQLite database and backups...' };
    state = updateStage(state, 'database_init', {
      status: 'in_progress',
      progressPercent: 30,
      startedAt: new Date().toISOString(),
      message: 'Creating .cortex-data subdirectories and checking SQLite integrity...',
    });
    saveSetupState(state);

    const dirs = ensureCortexDirectoryLayout();
    const integrity = verifySqliteIntegrity();
    const rw = runSqliteReadWriteProbe();
    const backup = createSqliteBackup();

    const dbOk = dirs.every((d) => d.exists) && integrity.ok && rw.ok;
    state = {
      ...state,
      backupPath: backup.backupPath,
      lastCompletedStageId: dbOk ? 'database_init' : state.lastCompletedStageId,
    };
    state = updateStage(state, 'database_init', {
      status: dbOk ? 'complete' : 'failed',
      progressPercent: 100,
      completedAt: new Date().toISOString(),
      message: dbOk
        ? `SQLite verified (${dirs.length} dirs, backup saved).`
        : 'SQLite verification encountered an error.',
      errorDetail: dbOk ? null : `${integrity.detail} ${rw.detail}`,
    });
    appendSetupLog({
      stage: 'database_init',
      level: dbOk ? 'info' : 'error',
      message: dbOk ? 'Local SQLite directory structure, integrity check, and backup succeeded.' : 'Database verification failed.',
      detail: backup.detail,
    });
    saveSetupState(state);
  }

  // Stage 4: Ollama setup check (never simulates installing binaries in browser)
  const ollamaStatus = await probeOllama(settings.ollamaBaseUrl, 1500);
  if (stagesToRun.has('ollama_setup') && !isCancelled()) {
    state = updateStage(state, 'ollama_setup', {
      status: 'in_progress',
      progressPercent: 50,
      startedAt: new Date().toISOString(),
      message: `Checking local Ollama endpoint at ${settings.ollamaBaseUrl}...`,
    });
    saveSetupState(state);

    if (ollamaStatus.reachable) {
      state = updateStage(state, 'ollama_setup', {
        status: 'complete',
        progressPercent: 100,
        completedAt: new Date().toISOString(),
        message: `Connected to local Ollama (${ollamaStatus.models.length} model(s), ${ollamaStatus.latencyMs ?? 0} ms).`,
      });
      appendSetupLog({
        stage: 'ollama_setup',
        level: 'info',
        message: `Ollama reachable at ${ollamaStatus.baseUrl}.`,
      });
    } else {
      const warnMsg =
        'Ollama is not running on 127.0.0.1:11434. Browser-mode setup cannot silently install Windows executables; use the Tauri 2 Windows host or install Ollama from https://ollama.com/download/windows.';
      state.warnings.push(warnMsg);
      state = updateStage(state, 'ollama_setup', {
        status: 'warning',
        progressPercent: 100,
        completedAt: new Date().toISOString(),
        message: 'Ollama service not reachable on localhost.',
        userImpact: 'Local AI responses remain paused until Ollama runs locally. No cloud fallback is used.',
        recommendedAction: 'Start Ollama locally or launch setup from the Tauri 2 desktop build.',
      });
      appendSetupLog({
        stage: 'ollama_setup',
        level: 'warn',
        message: 'Ollama not reachable on loopback.',
        detail: ollamaStatus.error || undefined,
      });
    }
    state.lastCompletedStageId = 'ollama_setup';
    saveSetupState(state);
  }

  // Stage 5: Hardware-aware model selection
  if (stagesToRun.has('model_selection') && !isCancelled()) {
    state = updateStage(state, 'model_selection', {
      status: 'in_progress',
      progressPercent: 50,
      startedAt: new Date().toISOString(),
      message: 'Evaluating RAM, CPU, GPU, and installed Ollama models...',
    });
    saveSetupState(state);

    modelRec = selectOptimalModelProfile(hardware, ollamaStatus.models, modelPref);
    const updatedSettings = loadSettings();
    const shouldPersistModel = ollamaStatus.reachable && modelRec.reusingInstalledModel;

    if (shouldPersistModel) {
      saveSettings({
        ...updatedSettings,
        activeReasoningModel: modelRec.reasoningModel,
        contextLength: modelRec.recommendedContextLength,
        computePreference: modelRec.computeMode,
      });
    } else {
      saveSettings({
        ...updatedSettings,
        contextLength: modelRec.recommendedContextLength,
        computePreference: modelRec.computeMode,
      });
    }

    state = { ...state, modelRecommendation: modelRec, lastCompletedStageId: 'model_selection' };
    state = updateStage(state, 'model_selection', {
      status: shouldPersistModel ? 'complete' : 'warning',
      progressPercent: 100,
      completedAt: new Date().toISOString(),
      message: shouldPersistModel
        ? `Reusing installed model ${modelRec.reasoningModel} (${modelRec.tier}).`
        : `Recommended ${modelRec.reasoningModel} (${modelRec.tier}) — awaiting Ollama pull.`,
      userImpact: shouldPersistModel
        ? null
        : 'Model was selected for your hardware but not downloaded because Ollama is offline.',
      recommendedAction: shouldPersistModel
        ? null
        : `Run "ollama pull ${modelRec.reasoningModel}" once Ollama is running locally.`,
    });
    appendSetupLog({
      stage: 'model_selection',
      level: shouldPersistModel ? 'info' : 'warn',
      message: modelRec.rationale,
      detail: `Official source: ${modelRec.officialOllamaLibraryUrl}`,
    });
    saveSetupState(state);
  }

  // Stage 6: Minecraft worker manifest & probe
  if (stagesToRun.has('minecraft_worker') && !isCancelled()) {
    if (!custom.minecraftWorker) {
      state = updateStage(state, 'minecraft_worker', {
        status: 'skipped',
        progressPercent: 100,
        completedAt: new Date().toISOString(),
        message: 'Skipped by selected setup profile.',
      });
    } else {
      state = updateStage(state, 'minecraft_worker', {
        status: 'in_progress',
        progressPercent: 50,
        startedAt: new Date().toISOString(),
        message: 'Writing pinned Mineflayer manifest and probing localhost worker...',
      });
      saveSetupState(state);

      const manifestPath = scaffoldMinecraftWorkerManifest();
      const mcProbe = await probeLoopbackWorker(settings.minecraftWorkerUrl, 450);

      state = updateStage(state, 'minecraft_worker', {
        status: mcProbe.online ? 'complete' : 'warning',
        progressPercent: 100,
        completedAt: new Date().toISOString(),
        message: mcProbe.online
          ? 'Mineflayer worker online and responding.'
          : 'Manifest prepared. Worker ready for local installation/configuration.',
        userImpact: mcProbe.online ? null : 'Optional Minecraft sidecar is not started. Core AI is unaffected.',
      });
      appendSetupLog({
        stage: 'minecraft_worker',
        level: mcProbe.online ? 'info' : 'warn',
        message: mcProbe.online
          ? `Minecraft worker active at ${settings.minecraftWorkerUrl}.`
          : `Created pinned Mineflayer manifest at ${manifestPath}; worker not currently listening.`,
      });
    }
    state.lastCompletedStageId = 'minecraft_worker';
    saveSetupState(state);
  }

  // Stage 7: Python learning worker manifest & probe
  if (stagesToRun.has('learning_worker') && !isCancelled()) {
    if (!custom.learningWorker) {
      state = updateStage(state, 'learning_worker', {
        status: 'skipped',
        progressPercent: 100,
        completedAt: new Date().toISOString(),
        message: 'Skipped by selected setup profile.',
      });
    } else {
      state = updateStage(state, 'learning_worker', {
        status: 'in_progress',
        progressPercent: 50,
        startedAt: new Date().toISOString(),
        message: 'Writing isolated Python RL requirements manifest and probing worker...',
      });
      saveSetupState(state);

      const computeMode = modelRec?.computeMode ?? 'cpu';
      const reqPath = scaffoldLearningWorkerManifest(computeMode);
      const pyProbe = await probeLoopbackWorker(settings.pythonWorkerUrl, 450);

      state = updateStage(state, 'learning_worker', {
        status: pyProbe.online ? 'complete' : 'warning',
        progressPercent: 100,
        completedAt: new Date().toISOString(),
        message: pyProbe.online
          ? 'Python RL worker responding on localhost.'
          : `Requirements manifest saved (${computeMode.toUpperCase()} mode). Worker not started.`,
        userImpact: pyProbe.online ? null : 'Optional reinforcement learning worker is inactive. Core AI is unaffected.',
      });
      appendSetupLog({
        stage: 'learning_worker',
        level: pyProbe.online ? 'info' : 'warn',
        message: pyProbe.online
          ? `Python RL worker active at ${settings.pythonWorkerUrl}.`
          : `Created isolated requirements manifest at ${reqPath}.`,
      });
    }
    state.lastCompletedStageId = 'learning_worker';
    saveSetupState(state);
  }

  // Stage 8: Service configuration manifest
  if (stagesToRun.has('service_config') && !isCancelled()) {
    state = updateStage(state, 'service_config', {
      status: 'in_progress',
      progressPercent: 60,
      startedAt: new Date().toISOString(),
      message: 'Writing validated loopback-only configuration and resource limits...',
    });
    saveSetupState(state);

    const limits = computeResourceLimits(hardware.totalRamBytes);
    const curSettings = loadSettings();
    saveSettings({
      ...curSettings,
      offlineLock: true,
      workingMemoryCapacity: limits.recommendedWorkingMemoryCapacity,
    });

    const runtimeCfgPath = writeSafeJsonFile('configuration/cortex-runtime.json', {
      generatedAt: new Date().toISOString(),
      profile,
      offlineLock: true,
      endpoints: {
        ollama: curSettings.ollamaBaseUrl,
        minecraftWorker: curSettings.minecraftWorkerUrl,
        pythonWorker: curSettings.pythonWorkerUrl,
      },
      resourceLimits: limits,
      modelRecommendation: modelRec,
    });

    state = updateStage(state, 'service_config', {
      status: 'complete',
      progressPercent: 100,
      completedAt: new Date().toISOString(),
      message: `Saved loopback runtime config (WM cap ${limits.recommendedWorkingMemoryCapacity}).`,
    });
    appendSetupLog({
      stage: 'service_config',
      level: 'info',
      message: `Generated validated runtime configuration at ${runtimeCfgPath}.`,
    });
    state.lastCompletedStageId = 'service_config';
    saveSetupState(state);
  }

  // Stage 9: System verification / diagnostics
  if (stagesToRun.has('system_verification') && !isCancelled()) {
    state = { ...state, lifecycleState: 'VERIFYING', currentTask: 'Running live system diagnostics...' };
    state = updateStage(state, 'system_verification', {
      status: 'in_progress',
      progressPercent: 60,
      startedAt: new Date().toISOString(),
      message: 'Testing SQLite, cognitive engine, memory vectors, Ollama, and security...',
    });
    saveSetupState(state);

    const diag = await runSystemDiagnostics();
    const coreFailed = diag.results.some((d) => d.category === 'core' && d.status === 'failed');

    state = {
      ...state,
      diagnostics: diag.results,
      readinessVerdict: diag.verdict,
      lastCompletedStageId: 'system_verification',
    };
    state = updateStage(state, 'system_verification', {
      status: coreFailed ? 'warning' : 'complete',
      progressPercent: 100,
      completedAt: new Date().toISOString(),
      message: `Diagnostics complete · verdict: ${diag.verdict.replaceAll('_', ' ')}.`,
      userImpact: coreFailed
        ? 'One or more core checks (such as Ollama availability) require action before local AI inference works.'
        : null,
    });
    appendSetupLog({
      stage: 'system_verification',
      level: coreFailed ? 'warn' : 'info',
      message: `System diagnostics finished with verdict ${diag.verdict}.`,
    });
  }

  if (isCancelled()) {
    state = {
      ...state,
      lifecycleState: 'CANCELLED',
      currentTask: 'Setup cancelled cleanly at checkpoint. Completed stages are preserved.',
    };
    return saveSetupState(state);
  }

  const finalLifecycle = deriveLifecycleStateFromDiagnostics(
    state.readinessVerdict,
    state.warnings.length > 0,
  );
  state = {
    ...state,
    lifecycleState: finalLifecycle,
    overallProgressPercent: computeOverallProgress(state.stages),
    currentStageId: null,
    currentTask:
      state.readinessVerdict === 'FULLY_READY'
        ? 'All core systems and optional integrations verified ready.'
        : state.readinessVerdict === 'READY_WITH_OPTIONAL_MISSING'
          ? 'Core system is ready. Optional integrations can be started later.'
          : 'Local workspace, database, and configs are ready. Install/start Ollama to complete AI readiness.',
    completedAt: new Date().toISOString(),
  };

  appendCognitiveEvent({
    phase: 'EVALUATE',
    module: 'Setup Orchestrator',
    summary: `Setup completed (${state.readinessVerdict.replaceAll('_', ' ')})`,
    detail: `Profile: ${profile}. Verified ${state.diagnostics.filter((d) => d.status === 'passed').length}/${state.diagnostics.length} diagnostic checks.`,
    severity: state.readinessVerdict === 'SETUP_INCOMPLETE' ? 'warn' : 'info',
  });

  return saveSetupState(state);
}

export async function runSafeAutoRepair(): Promise<{
  state: SetupPersistedState;
  fixedCount: number;
  summary: string;
}> {
  let state = loadSetupState();
  state = { ...state, lifecycleState: 'REPAIRING', currentTask: 'Running safe non-destructive auto-repair...' };
  saveSetupState(state);

  let fixedCount = 0;
  const actions: string[] = [];

  // 1. Restore missing directory layout
  const beforeDirs = getCortexDirectoryLayoutStatus().filter((d) => !d.exists).length;
  ensureCortexDirectoryLayout();
  if (beforeDirs > 0) {
    fixedCount += beforeDirs;
    actions.push(`Restored ${beforeDirs} missing directory(ies)`);
  }

  // 2. Enforce offline loopback lock if disabled
  const settings = loadSettings();
  if (!settings.offlineLock) {
    saveSettings({ ...settings, offlineLock: true });
    fixedCount += 1;
    actions.push('Re-enabled loopback offline lock');
  }

  // 3. Create safety backup of SQLite (never modifies or deletes user memories)
  const backup = createSqliteBackup();
  if (backup.ok) {
    state.backupPath = backup.backupPath;
    actions.push('Created verified SQLite safety backup');
  }

  // 4. Re-run live diagnostics
  const diag = await runSystemDiagnostics();
  const summary =
    actions.length > 0
      ? `${actions.join('; ')}. Diagnostics verdict: ${diag.verdict.replaceAll('_', ' ')}.`
      : `No safe local repairs were needed. Diagnostics verdict: ${diag.verdict.replaceAll('_', ' ')}.`;

  appendSetupLog({
    stage: 'system',
    level: 'info',
    message: `Auto-repair finished: ${summary}`,
  });

  state = {
    ...state,
    diagnostics: diag.results,
    readinessVerdict: diag.verdict,
    lifecycleState: deriveLifecycleStateFromDiagnostics(diag.verdict, state.warnings.length > 0),
    currentTask: summary,
    repairHistory: [
      { timestamp: new Date().toISOString(), summary, fixedCount },
      ...state.repairHistory.slice(0, 19),
    ],
  };

  return { state: saveSetupState(state), fixedCount, summary };
}

export function getOfficialSources() {
  return OFFICIAL_DOWNLOAD_SOURCES;
}
