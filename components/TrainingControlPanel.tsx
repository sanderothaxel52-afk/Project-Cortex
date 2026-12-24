'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { LEARNING_MODE_CATALOG } from '@/lib/training/service-graph';
import type {
  LearningMode,
  ManagedServiceState,
  TrainingConfig,
  TrainingStatusPayload,
  WindowsStartupSettings,
} from '@/lib/training/types';

interface TrainingControlPanelProps {
  onStateChange: () => Promise<void>;
  runtimeEnvironment: 'web_local_preview' | 'tauri_desktop';
}

function serviceBadgeLabel(svc: ManagedServiceState): { text: string; tone: string } {
  switch (svc.status) {
    case 'running':
      return { text: 'Running', tone: 'text-[#10B981]' };
    case 'ready':
      return { text: 'Ready', tone: 'text-[#10B981]' };
    case 'connected':
      return { text: 'Connected', tone: 'text-[#10B981]' };
    case 'paused':
      return { text: 'Paused', tone: 'text-[#F59E0B]' };
    case 'starting':
      return { text: 'Starting', tone: 'text-[#22D3EE]' };
    case 'offline':
      return { text: 'Offline', tone: 'text-[#F59E0B]' };
    case 'error':
      return { text: 'Error', tone: 'text-[#F43F5E]' };
    case 'stopped':
      return { text: 'Stopped', tone: 'text-[#F43F5E]' };
    default:
      return { text: 'Not configured', tone: 'text-[#6C7B8F]' };
  }
}

function stageTone(status: string): string {
  if (status === 'passed' || status === 'reused') return 'text-[#10B981]';
  if (status === 'failed') return 'text-[#F43F5E]';
  if (status === 'warning') return 'text-[#F59E0B]';
  if (status === 'running') return 'text-[#22D3EE]';
  return 'text-[#6C7B8F]';
}

export default function TrainingControlPanel({
  onStateChange,
  runtimeEnvironment,
}: TrainingControlPanelProps) {
  const [payload, setPayload] = useState<TrainingStatusPayload | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/training/status', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as TrainingStatusPayload;
      setPayload(json);
    } catch {
      // Quietly keep previous state on transient network hiccup
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/training/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: TrainingStatusPayload | null) => {
        if (active && json) setPayload(json);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const runAction = async (
    action: 'start' | 'pause' | 'resume' | 'stop' | 'emergency_stop' | 'reset_emergency',
  ) => {
    setBusyAction(action);
    setFeedback(null);
    try {
      const res = await fetch('/api/training/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as TrainingStatusPayload & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Training control request failed.');
      }
      setPayload(json);
      if (json.run.status === 'failed' || json.run.status === 'emergency_stopped') {
        setFeedback({
          tone: json.run.status === 'emergency_stopped' ? 'err' : 'warn',
          text: json.run.lastVerdictMessage,
        });
      } else {
        setFeedback({ tone: 'ok', text: json.run.lastVerdictMessage });
      }
      await onStateChange();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to execute training action.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const saveConfig = async (patch: {
    trainingConfig?: Partial<TrainingConfig>;
    windowsStartup?: Partial<WindowsStartupSettings>;
  }) => {
    setBusyAction('config');
    setFeedback(null);
    try {
      const res = await fetch('/api/training/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = (await res.json()) as TrainingStatusPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Unable to save configuration.');
      setPayload(json);
      setFeedback({ tone: 'ok', text: 'Saved local training configuration to SQLite.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save configuration.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const run = payload?.run;
  const config = payload?.config;
  const winStart = payload?.windowsStartup;
  const metrics = payload?.metrics;
  const services = run?.services ?? [];
  const coreServices = services.filter((s) => s.id !== 'sqlite');
  const ollamaReady = services.find((s) => s.id === 'ollama')?.healthy ?? false;
  const sqliteReady = services.find((s) => s.id === 'sqlite')?.healthy ?? false;
  const allCoreReady = sqliteReady && ollamaReady && run?.status !== 'emergency_stopped';

  let headline = 'CHECKING SERVICES';
  let headlineTone = 'text-[#98A6B8]';
  let subtitle = 'Inspecting local SQLite, Ollama, and worker health endpoints.';
  if (run) {
    if (run.status === 'emergency_stopped') {
      headline = 'EMERGENCY STOP ACTIVE';
      headlineTone = 'text-[#F43F5E]';
      subtitle = 'All autonomous actions are immediately blocked until the emergency latch is cleared.';
    } else if (run.status === 'running') {
      headline = 'TRAINING ACTIVE';
      headlineTone = 'text-[#10B981]';
      subtitle = `${LEARNING_MODE_CATALOG[run.activeLearningMode].label} · LLM weights are not being fine-tuned.`;
    } else if (run.status === 'paused') {
      headline = 'TRAINING PAUSED';
      headlineTone = 'text-[#F59E0B]';
      subtitle = 'Working memory, goals, and checkpoints preserved locally.';
    } else if (allCoreReady) {
      headline = 'SYSTEM READY';
      headlineTone = 'text-[#10B981]';
      subtitle = 'All required local components operational.';
    } else {
      headline = 'CORE SERVICES OFFLINE';
      headlineTone = 'text-[#F59E0B]';
      subtitle = 'Local Ollama is not reachable yet. No cloud fallback is used.';
    }
  }

  return (
    <section className="rounded-lg border border-[#1E2836] bg-[#0B1017] p-5 sm:p-6">
      {/* Top header row matching the reference deck */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-xs font-semibold tracking-wider text-[#98A6B8]">
          PROJECT CORTEX
        </span>
        <span
          className={`font-mono text-xs font-medium ${
            runtimeEnvironment === 'tauri_desktop' ? 'text-[#10B981]' : 'text-[#98A6B8]'
          }`}
        >
          {runtimeEnvironment === 'tauri_desktop' ? 'Installed Desktop' : 'Web-Local Host'}
        </span>
      </div>

      {/* Real System Readiness Headline */}
      <div className="mt-4">
        <h2 className={`text-2xl font-bold tracking-tight sm:text-3xl ${headlineTone}`}>
          {headline}
        </h2>
        <p className="mt-1 text-xs text-[#98A6B8] sm:text-sm">{subtitle}</p>
      </div>

      {/* Core 4 Service Rows (exact honest health checks) */}
      <div className="mt-6 divide-y divide-[#1E2836] border-y border-[#1E2836]">
        {(coreServices.length > 0
          ? coreServices
          : [
              { id: 'ollama', name: 'Ollama', status: 'offline', detail: 'Probing localhost…' },
              { id: 'cognitive_engine', name: 'Cognitive engine', status: 'offline', detail: 'Probing…' },
              { id: 'minecraft_worker', name: 'Minecraft worker', status: 'not_configured', detail: 'Probing…' },
              { id: 'learning_worker', name: 'Learning worker', status: 'not_configured', detail: 'Probing…' },
            ]
        ).map((svc) => {
          const badge =
            'endpoint' in svc
              ? serviceBadgeLabel(svc as ManagedServiceState)
              : { text: 'Checking', tone: 'text-[#6C7B8F]' };
          return (
            <div
              key={svc.id}
              className="flex items-center justify-between gap-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-[#EEF2F7]">{svc.name}</p>
                <p className="truncate text-[11px] text-[#6C7B8F]">{svc.detail}</p>
              </div>
              <span className={`font-mono text-xs font-semibold whitespace-nowrap shrink-0 ${badge.tone}`}>
                {badge.text}
              </span>
            </div>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`mt-4 rounded-md border px-4 py-2.5 text-xs ${
            feedback.tone === 'ok'
              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
              : feedback.tone === 'warn'
                ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                : 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#F43F5E]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Primary Hero Button: START TRAINING / RESUME / RESET EMERGENCY */}
      <div className="mt-5">
        {run?.status === 'emergency_stopped' ? (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction('reset_emergency')}
            className="flex w-full flex-col items-center justify-center rounded-lg border border-[#F43F5E]/60 bg-[#F43F5E]/15 px-6 py-5 text-[#EEF2F7] transition-colors hover:bg-[#F43F5E]/25 disabled:opacity-50"
          >
            <RotateCcw className="h-6 w-6 text-[#F43F5E]" />
            <span className="mt-2 text-base font-bold tracking-wide">
              {busyAction === 'reset_emergency' ? 'CLEARING LATCH…' : 'RESET EMERGENCY STOP'}
            </span>
            <span className="mt-0.5 text-xs text-[#98A6B8]">
              Clear safety lock to re-enable local startup checks
            </span>
          </button>
        ) : run?.status === 'paused' ? (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction('resume')}
            className="flex w-full flex-col items-center justify-center rounded-lg bg-[#10B981] px-6 py-5 text-[#06140F] transition-colors hover:bg-[#34D399] disabled:opacity-50"
          >
            <Play className="h-6 w-6" />
            <span className="mt-2 text-base font-bold tracking-wide">
              {busyAction === 'resume' ? 'VERIFYING SERVICES…' : 'RESUME TRAINING'}
            </span>
            <span className="mt-0.5 text-xs text-[#06140F]/80">
              Re-verify service health and resume autonomous learning
            </span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runAction('start')}
            className="flex w-full flex-col items-center justify-center rounded-lg bg-[#10B981] px-6 py-5 text-[#06140F] transition-colors hover:bg-[#34D399] disabled:opacity-50"
          >
            <BrainCircuit className="h-6 w-6" />
            <span className="mt-2 text-base font-bold tracking-wide">
              {busyAction === 'start' ? 'VERIFYING & STARTING…' : 'START TRAINING'}
            </span>
            <span className="mt-0.5 text-xs text-[#06140F]/85">
              Initialize Cortex and begin autonomous learning
            </span>
          </button>
        )}
      </div>

      {/* Secondary Controls Row: Pause | Stop | Emergency */}
      <div className="mt-3 grid grid-cols-3 gap-3">
        <button
          type="button"
          disabled={busyAction !== null || run?.status === 'emergency_stopped'}
          onClick={() => void runAction('pause')}
          className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#2B394D] bg-[#0F141C] px-3 py-3 text-xs font-semibold text-[#EEF2F7] transition-colors hover:border-[#F59E0B] disabled:opacity-40"
        >
          <Pause className="h-4 w-4 text-[#EEF2F7]" />
          Pause
        </button>

        <button
          type="button"
          disabled={busyAction !== null || run?.status === 'emergency_stopped'}
          onClick={() => void runAction('stop')}
          className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#2B394D] bg-[#0F141C] px-3 py-3 text-xs font-semibold text-[#EEF2F7] transition-colors hover:border-[#98A6B8] disabled:opacity-40"
        >
          <Square className="h-4 w-4 text-[#EEF2F7]" />
          Stop
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void runAction('emergency_stop')}
          className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#F43F5E]/40 bg-[#0F141C] px-3 py-3 text-xs font-semibold text-[#F43F5E] transition-colors hover:bg-[#F43F5E]/15 disabled:opacity-40"
        >
          <ShieldAlert className="h-4 w-4 text-[#F43F5E]" />
          Emergency
        </button>
      </div>

      {/* Honest Learning Activity Strip (real SQLite counts only) */}
      {metrics && (
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#1E2836] pt-4 text-xs sm:grid-cols-4">
          <div>
            <p className="text-[#6C7B8F]">Experiences Collected</p>
            <p className="mt-1 font-mono text-sm font-semibold text-[#EEF2F7] tabular-nums">
              {metrics.totalExperiences}
            </p>
          </div>
          <div>
            <p className="text-[#6C7B8F]">Learning Episodes</p>
            <p className="mt-1 font-mono text-sm font-semibold text-[#EEF2F7] tabular-nums">
              {metrics.learningEpisodes}
              {metrics.averageReward !== null ? ` (avg ${metrics.averageReward})` : ''}
            </p>
          </div>
          <div>
            <p className="text-[#6C7B8F]">Skills Created / Improved</p>
            <p className="mt-1 font-mono text-sm font-semibold text-[#EEF2F7] tabular-nums">
              {metrics.skillsCreated} / {metrics.skillsImproved}
            </p>
          </div>
          <div>
            <p className="text-[#6C7B8F]">Tasks OK / Failed</p>
            <p className="mt-1 font-mono text-sm font-semibold text-[#EEF2F7] tabular-nums">
              {metrics.successfulTasks} / {metrics.failedTasks}
            </p>
          </div>
        </div>
      )}

      {/* Toggles for Startup Sequence & Training Config */}
      <div className="mt-4 flex flex-wrap gap-2 border-t border-[#1E2836] pt-4">
        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          aria-expanded={showDetails}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#0F141C] px-3 py-1.5 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE]"
        >
          {showDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          Startup Sequence &amp; Logs
        </button>
        <button
          type="button"
          onClick={() => setShowConfig((v) => !v)}
          aria-expanded={showConfig}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#0F141C] px-3 py-1.5 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Training Configuration
        </button>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="ml-auto text-xs font-medium text-[#22D3EE] hover:underline"
        >
          Refresh health
        </button>
      </div>

      {/* Expandable 8-stage Startup Sequence & Service Logs */}
      {showDetails && run && (
        <div className="mt-4 space-y-4 rounded-md border border-[#1E2836] bg-[#080B10] p-4">
          <div className="divide-y divide-[#141B26] text-xs">
            {run.stages.map((s) => (
              <div
                key={s.id}
                className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-12 sm:items-center sm:gap-3"
              >
                <div className="sm:col-span-4">
                  <span className="font-mono text-[#6C7B8F] mr-2">{s.order}.</span>
                  <span className="font-medium text-[#EEF2F7]">{s.label}</span>
                </div>
                <p className="text-[#98A6B8] sm:col-span-6">{s.detail}</p>
                <div className="sm:col-span-2 sm:text-right">
                  <span className={`font-mono font-medium uppercase whitespace-nowrap shrink-0 ${stageTone(s.status)}`}>
                    {s.status}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {payload && payload.logs.length > 0 && (
            <div className="border-t border-[#1E2836] pt-3">
              <p className="mb-2 text-xs font-semibold text-[#EEF2F7]">Recent Service Logs</p>
              <div className="max-h-40 space-y-1 overflow-y-auto font-mono text-[11px]">
                {payload.logs.slice(0, 15).map((l) => (
                  <p key={l.id} className="text-[#98A6B8]">
                    <span className="text-[#6C7B8F]">{l.timestamp.slice(11, 19)}</span>{' '}
                    <span
                      className={
                        l.level === 'error'
                          ? 'text-[#F43F5E]'
                          : l.level === 'warn'
                            ? 'text-[#F59E0B]'
                            : 'text-[#22D3EE]'
                      }
                    >
                      [{l.service}]
                    </span>{' '}
                    {l.message}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Expandable Training Configuration & Windows Startup Settings */}
      {showConfig && config && winStart && (
        <div className="mt-4 space-y-4 rounded-md border border-[#1E2836] bg-[#080B10] p-4 text-xs">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="learning-mode-select" className="text-[#98A6B8]">
                Learning Mode
              </label>
              <select
                id="learning-mode-select"
                value={config.learningMode}
                onChange={(e) =>
                  void saveConfig({
                    trainingConfig: { learningMode: e.target.value as LearningMode },
                  })
                }
                className="w-full rounded border border-[#2B394D] bg-[#0F141C] px-3 py-2 text-xs text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              >
                {(Object.keys(LEARNING_MODE_CATALOG) as LearningMode[]).map((m) => (
                  <option key={m} value={m}>
                    {LEARNING_MODE_CATALOG[m].label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#6C7B8F]">
                {LEARNING_MODE_CATALOG[config.learningMode].description}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[#98A6B8]">Max Duration (min)</span>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={config.maxDurationMinutes}
                  onChange={(e) =>
                    void saveConfig({
                      trainingConfig: { maxDurationMinutes: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded border border-[#2B394D] bg-[#0F141C] px-2.5 py-2 font-mono text-xs text-[#EEF2F7]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#98A6B8]">Checkpoint (min)</span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={config.checkpointIntervalMinutes}
                  onChange={(e) =>
                    void saveConfig({
                      trainingConfig: { checkpointIntervalMinutes: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded border-[#2B394D] bg-[#0F141C] px-2.5 py-2 font-mono text-xs text-[#EEF2F7]"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 border-t border-[#1E2836] pt-3 sm:grid-cols-2">
            {(
              [
                {
                  key: 'minecraftEnabled',
                  label: 'Enable Minecraft worker check',
                  checked: config.minecraftEnabled,
                },
                {
                  key: 'minecraftAuthorizedToConnect',
                  label: 'Authorize Minecraft server connection',
                  checked: config.minecraftAuthorizedToConnect,
                },
                {
                  key: 'reinforcementLearningEnabled',
                  label: 'Enable optional Python RL worker',
                  checked: config.reinforcementLearningEnabled,
                },
                {
                  key: 'experienceCollectionEnabled',
                  label: 'Collect experience memories',
                  checked: config.experienceCollectionEnabled,
                },
                {
                  key: 'backgroundReflectionEnabled',
                  label: 'Background reflection & consolidation',
                  checked: config.backgroundReflectionEnabled,
                },
                {
                  key: 'allowExternalOllamaStopOnExit',
                  label: 'Allow Stop to request Ollama shutdown (desktop only)',
                  checked: config.allowExternalOllamaStopOnExit,
                },
              ] as const
            ).map((item) => (
              <label key={item.key} className="inline-flex items-center gap-2 text-[#EEF2F7]">
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) =>
                    void saveConfig({
                      trainingConfig: { [item.key]: e.target.checked },
                    })
                  }
                  className="accent-[#10B981]"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>

          <div className="border-t border-[#1E2836] pt-3">
            <p className="mb-2 font-semibold text-[#EEF2F7]">
              Windows Startup &amp; Update Preferences (disabled by default)
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="inline-flex items-center gap-2 text-[#98A6B8]">
                <input
                  type="checkbox"
                  checked={winStart.startAppOnLogin}
                  onChange={(e) =>
                    void saveConfig({
                      windowsStartup: { startAppOnLogin: e.target.checked },
                    })
                  }
                  className="accent-[#22D3EE]"
                />
                Start Project Cortex when Windows starts
              </label>
              <label className="inline-flex items-center gap-2 text-[#98A6B8]">
                <input
                  type="checkbox"
                  checked={winStart.startServicesOnLogin}
                  onChange={(e) =>
                    void saveConfig({
                      windowsStartup: { startServicesOnLogin: e.target.checked },
                    })
                  }
                  className="accent-[#22D3EE]"
                />
                Start local services on login
              </label>
              <label className="inline-flex items-center gap-2 text-[#98A6B8]">
                <input
                  type="checkbox"
                  checked={winStart.resumePreviousSession}
                  onChange={(e) =>
                    void saveConfig({
                      windowsStartup: { resumePreviousSession: e.target.checked },
                    })
                  }
                  className="accent-[#22D3EE]"
                />
                Resume previous training session
              </label>
              <label className="inline-flex items-center gap-2 text-[#98A6B8]">
                <input
                  type="checkbox"
                  checked={winStart.autoCheckUpdates}
                  onChange={(e) =>
                    void saveConfig({
                      windowsStartup: { autoCheckUpdates: e.target.checked },
                    })
                  }
                  className="accent-[#22D3EE]"
                />
                Check for new GitHub installer releases
              </label>
            </div>
            <p className="mt-2 text-[11px] text-[#6C7B8F]">
              LLM weight fine-tuning is never started automatically by START TRAINING.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
