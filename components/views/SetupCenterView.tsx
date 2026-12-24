'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Stethoscope,
  Wrench,
  XCircle,
} from 'lucide-react';
import { formatBytes } from '@/lib/config/defaults';
import type {
  ModelProfileTier,
  SetupCustomComponents,
  SetupProfile,
  SetupStatusPayload,
  StageStatus,
} from '@/lib/setup/types';

interface SetupCenterViewProps {
  onSetupChanged: () => Promise<void>;
  onOpenOverview: () => void;
}

const STAGE_LABEL_STYLE: Record<StageStatus, { text: string; tone: string }> = {
  waiting: { text: 'Waiting', tone: 'text-[#6C7B8F]' },
  in_progress: { text: 'In Progress', tone: 'text-[#22D3EE]' },
  complete: { text: 'Complete', tone: 'text-[#10B981]' },
  warning: { text: 'Needs Attention', tone: 'text-[#F59E0B]' },
  failed: { text: 'Failed', tone: 'text-[#F43F5E]' },
  skipped: { text: 'Skipped', tone: 'text-[#6C7B8F]' },
  cancelled: { text: 'Cancelled', tone: 'text-[#F59E0B]' },
};

const VERDICT_COPY = {
  FULLY_READY: { label: 'FULLY READY', tone: 'text-[#10B981]', border: 'border-[#10B981]/40 bg-[#10B981]/5' },
  CORE_READY: { label: 'CORE READY', tone: 'text-[#10B981]', border: 'border-[#10B981]/40 bg-[#10B981]/5' },
  READY_WITH_OPTIONAL_MISSING: {
    label: 'READY WITH OPTIONAL COMPONENTS MISSING',
    tone: 'text-[#F59E0B]',
    border: 'border-[#F59E0B]/40 bg-[#F59E0B]/5',
  },
  SETUP_INCOMPLETE: {
    label: 'SETUP INCOMPLETE',
    tone: 'text-[#F59E0B]',
    border: 'border-[#F59E0B]/40 bg-[#F59E0B]/5',
  },
} as const;

export default function SetupCenterView({
  onSetupChanged,
  onOpenOverview,
}: SetupCenterViewProps) {
  const [payload, setPayload] = useState<SetupStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<null | 'run' | 'inspect' | 'diag' | 'repair' | 'cancel' | 'reset'>(null);
  const [profile, setProfile] = useState<SetupProfile>('full');
  const [modelPref, setModelPref] = useState<ModelProfileTier>('auto');
  const [custom, setCustom] = useState<SetupCustomComponents>({
    database: true,
    ollama: true,
    models: true,
    embeddings: true,
    minecraftWorker: true,
    learningWorker: true,
  });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    const res = await fetch('/api/setup/status', { cache: 'no-store' });
    if (!res.ok) throw new Error('Unable to load local setup state.');
    const json = (await res.json()) as SetupStatusPayload;
    setPayload(json);
    setProfile(json.state.profile);
    setModelPref(json.state.modelProfilePreference);
    setCustom(json.state.customComponents);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/setup/status', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to load local setup state.');
        return (await res.json()) as SetupStatusPayload;
      })
      .then((json) => {
        if (!active) return;
        setPayload(json);
        setProfile(json.state.profile);
        setModelPref(json.state.modelProfilePreference);
        setCustom(json.state.customComponents);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Load failed.' });
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRunSetup = async (resume = false) => {
    setBusy('run');
    setFeedback(null);
    try {
      const res = await fetch('/api/setup/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profile,
          modelProfilePreference: modelPref,
          customComponents: custom,
          resumeFromCheckpoint: resume,
        }),
      });
      const json = (await res.json()) as SetupStatusPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Setup failed to run.');
      setPayload(json);
      setFeedback({
        tone: json.state.readinessVerdict === 'FULLY_READY' ? 'ok' : 'warn',
        text: json.state.currentTask,
      });
      await onSetupChanged();
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Setup error.' });
    } finally {
      setBusy(null);
    }
  };

  const handleInspect = async () => {
    setBusy('inspect');
    setFeedback(null);
    try {
      const res = await fetch('/api/setup/inspect', { method: 'POST' });
      if (!res.ok) throw new Error('System inspection failed.');
      await loadStatus();
      setFeedback({ tone: 'ok', text: 'Updated live hardware and runtime detection.' });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Inspection error.' });
    } finally {
      setBusy(null);
    }
  };

  const handleDiagnostics = async () => {
    setBusy('diag');
    setFeedback(null);
    try {
      const res = await fetch('/api/setup/diagnostics', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error('Diagnostics failed to run.');
      await loadStatus();
      const passed = (json.results as Array<{ status: string }>).filter((r) => r.status === 'passed').length;
      setFeedback({
        tone: json.verdict === 'FULLY_READY' ? 'ok' : 'warn',
        text: `Diagnostics finished: ${passed}/${json.results.length} checks passed (${String(json.verdict).replaceAll('_', ' ')}).`,
      });
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Diagnostics error.' });
    } finally {
      setBusy(null);
    }
  };

  const handleRepair = async () => {
    setBusy('repair');
    setFeedback(null);
    try {
      const res = await fetch('/api/setup/repair', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error('Auto-repair failed.');
      await loadStatus();
      setFeedback({ tone: 'ok', text: json.summary });
      await onSetupChanged();
    } catch (err) {
      setFeedback({ tone: 'err', text: err instanceof Error ? err.message : 'Repair error.' });
    } finally {
      setBusy(null);
    }
  };

  const handleCancel = async () => {
    setBusy('cancel');
    try {
      await fetch('/api/setup/cancel', { method: 'POST' });
      await loadStatus();
      setFeedback({ tone: 'warn', text: 'Setup cancelled cleanly. Completed checkpoints remain saved.' });
    } finally {
      setBusy(null);
    }
  };

  const handleReset = async () => {
    setBusy('reset');
    setFeedback(null);
    try {
      await fetch('/api/setup/reset', { method: 'POST' });
      await loadStatus();
      setFeedback({ tone: 'ok', text: 'Setup checkpoints reset. Your memories, goals, and settings were preserved.' });
    } finally {
      setBusy(null);
    }
  };

  if (loading || !payload) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-lg border border-[#1E2836] bg-[#0F141C]" />
        <div className="h-72 rounded-lg border border-[#1E2836] bg-[#0F141C]" />
      </div>
    );
  }

  const { state, logs, officialSources, directories } = payload;
  const verdictMeta = VERDICT_COPY[state.readinessVerdict];
  const isResumable = state.lifecycleState === 'CANCELLED' || state.lifecycleState === 'FAILED';
  const hasRun = state.lifecycleState !== 'NOT_STARTED';

  return (
    <div className="space-y-6">
      {/* Header + Primary One-Click Action */}
      <div className="flex flex-col gap-5 border-b border-[#1E2836] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <p className="text-xs text-[#98A6B8]">
            Automated local provisioning · State: {state.lifecycleState.replaceAll('_', ' ')}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-[#EEF2F7] sm:text-3xl">
            Setup Center
          </h1>
          <p className="max-w-2xl text-sm text-[#98A6B8]">
            Inspects your hardware, checks local runtimes, initializes SQLite with backups, selects an appropriate quantized model, scaffolds worker manifests, and runs live diagnostics without cloud services.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleRunSetup(false)}
            className="inline-flex items-center gap-2 rounded-md bg-[#22D3EE] px-5 py-2.5 text-xs font-semibold tracking-wide text-[#080B10] transition-colors hover:bg-[#38BDF8] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {busy === 'run' ? 'Running Setup...' : 'SET UP PROJECT CORTEX'}
          </button>

          {isResumable && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRunSetup(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#22D3EE]/50 bg-[#0F141C] px-3.5 py-2.5 text-xs font-medium text-[#22D3EE] hover:bg-[#141B26] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Resume Setup
            </button>
          )}

          {busy === 'run' && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#F59E0B]/50 bg-[#0F141C] px-3.5 py-2.5 text-xs font-medium text-[#F59E0B] hover:bg-[#141B26] whitespace-nowrap shrink-0"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel Setup
            </button>
          )}
        </div>
      </div>

      {/* Honest runtime scope notice */}
      <div className="rounded-lg border border-[#2B394D] bg-[#0F141C] px-4 py-3 text-xs leading-relaxed text-[#98A6B8]">
        <span className="font-semibold text-[#EEF2F7]">Host execution boundary: </span>
        {state.environmentNotice}
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-4 py-3 text-xs ${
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

      {/* Setup Profile & Model Selection Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-5">
          <div className="border-b border-[#1E2836] pb-3">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Setup &amp; Model Profiles</h2>
            <p className="mt-0.5 text-xs text-[#98A6B8]">
              Optional components never block the core AI system.
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs text-[#6C7B8F]">Setup Profile</p>
            <div className="inline-flex rounded-md border border-[#1E2836] bg-[#080B10] p-1" role="group" aria-label="Setup profile">
              {(['minimal', 'full', 'custom'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProfile(p)}
                  className={`rounded px-3 py-1.5 text-xs font-medium capitalize whitespace-nowrap shrink-0 ${
                    profile === p ? 'bg-[#1D2838] text-[#22D3EE]' : 'text-[#98A6B8] hover:text-[#EEF2F7]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {profile === 'custom' && (
            <div className="grid grid-cols-2 gap-2 rounded-md border border-[#1E2836] bg-[#080B10] p-3 text-xs text-[#EEF2F7]">
              {(
                [
                  { key: 'database', label: 'SQLite Database' },
                  { key: 'ollama', label: 'Ollama Check' },
                  { key: 'models', label: 'Model Selection' },
                  { key: 'embeddings', label: 'Embeddings' },
                  { key: 'minecraftWorker', label: 'Minecraft Worker' },
                  { key: 'learningWorker', label: 'Python RL Worker' },
                ] as const
              ).map((item) => (
                <label key={item.key} className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={custom[item.key]}
                    onChange={(e) => setCustom((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                    className="accent-[#22D3EE]"
                  />
                  {item.label}
                </label>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="model-tier-select" className="text-xs text-[#6C7B8F]">
              Model Profile Preference
            </label>
            <select
              id="model-tier-select"
              value={modelPref}
              onChange={(e) => setModelPref(e.target.value as ModelProfileTier)}
              className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-xs text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
            >
              <option value="auto">Auto (match detected RAM/GPU)</option>
              <option value="lightweight">Lightweight (llama3.2:3b · low RAM/CPU)</option>
              <option value="balanced">Balanced (qwen2.5:7b · recommended PC)</option>
              <option value="advanced">Advanced (qwen2.5:14b · workstation)</option>
            </select>
          </div>

          {state.modelRecommendation && (
            <div className="border-t border-[#1E2836] pt-3 text-xs">
              <p className="font-medium text-[#EEF2F7]">
                Recommended: <span className="font-mono text-[#22D3EE]">{state.modelRecommendation.reasoningModel}</span>
              </p>
              <p className="mt-1 text-[#98A6B8]">{state.modelRecommendation.rationale}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 border-t border-[#1E2836] pt-3">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleInspect()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-1.5 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy === 'inspect' ? 'animate-spin' : ''}`} />
              Inspect Hardware
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleDiagnostics()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-1.5 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE] disabled:opacity-50"
            >
              <Stethoscope className="h-3.5 w-3.5" />
              {busy === 'diag' ? 'Running...' : 'Run System Diagnostics'}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRepair()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-1.5 text-xs font-medium text-[#EEF2F7] hover:border-[#10B981] disabled:opacity-50"
            >
              <Wrench className="h-3.5 w-3.5" />
              {busy === 'repair' ? 'Repairing...' : 'Auto-Repair'}
            </button>
            {hasRun && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleReset()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-1.5 text-xs text-[#98A6B8] hover:text-[#EEF2F7] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Checkpoints
              </button>
            )}
          </div>
        </section>

        {/* Live Stage Progress Checklist */}
        <section className="flex flex-col rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-7">
          <div className="space-y-3 border-b border-[#1E2836] px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-[#EEF2F7]">Setup Pipeline Progress</h2>
              <span className="font-mono text-xs font-semibold text-[#EEF2F7] tabular-nums">
                {state.overallProgressPercent}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#1E2836]">
              <div
                className="h-full bg-[#22D3EE] transition-all duration-300"
                style={{ width: `${state.overallProgressPercent}%` }}
              />
            </div>
            <p className="text-xs text-[#98A6B8]">{state.currentTask}</p>
          </div>

          <div className="divide-y divide-[#1E2836]">
            {state.stages.map((stage) => {
              const style = STAGE_LABEL_STYLE[stage.status];
              return (
                <div
                  key={stage.id}
                  className="grid grid-cols-1 gap-2 px-5 py-3 sm:grid-cols-12 sm:items-center sm:gap-3"
                >
                  <div className="sm:col-span-4">
                    <p className="text-sm font-medium text-[#EEF2F7]">{stage.label}</p>
                    <p className="text-[11px] text-[#6C7B8F]">{stage.message}</p>
                  </div>
                  <div className="sm:col-span-5">
                    {stage.userImpact && (
                      <p className="text-[11px] text-[#F59E0B]">{stage.userImpact}</p>
                    )}
                    {stage.errorDetail && (
                      <p className="text-[11px] text-[#F43F5E]">{stage.errorDetail}</p>
                    )}
                  </div>
                  <div className="sm:col-span-3 sm:text-right">
                    <span className={`font-mono text-[11px] font-medium whitespace-nowrap shrink-0 ${style.tone}`}>
                      {style.text}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Final Setup Report & Diagnostics */}
      {(state.diagnostics.length > 0 || state.hardware) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Verdict & Diagnostic Checks */}
          <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-7">
            <div className={`flex flex-col gap-2 border-b border-[#1E2836] px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${verdictMeta.border}`}>
              <div>
                <p className="text-[11px] font-medium text-[#98A6B8]">System Readiness Verdict</p>
                <p className={`mt-0.5 font-mono text-sm font-semibold ${verdictMeta.tone}`}>
                  {verdictMeta.label}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenOverview}
                className="rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-1.5 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE] whitespace-nowrap shrink-0"
              >
                Open Overview
              </button>
            </div>

            {state.diagnostics.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-[#6C7B8F]">
                Run Setup or Diagnostics to populate real component verification checks.
              </p>
            ) : (
              <div className="divide-y divide-[#1E2836]">
                {state.diagnostics.map((d) => {
                  const tone =
                    d.status === 'passed'
                      ? 'text-[#10B981]'
                      : d.status === 'failed'
                        ? 'text-[#F43F5E]'
                        : 'text-[#F59E0B]';
                  return (
                    <div key={d.id} className="grid grid-cols-1 gap-1 px-5 py-3 text-xs sm:grid-cols-12 sm:items-center sm:gap-3">
                      <div className="sm:col-span-4">
                        <p className="font-medium text-[#EEF2F7]">{d.component}</p>
                        <p className="text-[11px] text-[#6C7B8F] capitalize">{d.category}</p>
                      </div>
                      <p className="text-[#98A6B8] sm:col-span-5">{d.detail}</p>
                      <div className="sm:col-span-3 sm:text-right">
                        <span className={`font-mono font-medium uppercase whitespace-nowrap shrink-0 ${tone}`}>
                          {d.status.replace('_', ' ')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Detected Hardware & Runtimes */}
          <section className="space-y-4 rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-5">
            <div className="flex items-center gap-2 border-b border-[#1E2836] pb-3">
              <ShieldCheck className="h-4 w-4 text-[#22D3EE]" />
              <h2 className="text-sm font-semibold text-[#EEF2F7]">Detected Hardware &amp; Runtimes</h2>
            </div>

            {state.hardware && (
              <dl className="divide-y divide-[#1E2836] text-xs">
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-[#98A6B8]">Platform</dt>
                  <dd className="font-mono text-[#EEF2F7]">
                    {state.hardware.osPlatform} ({state.hardware.osArch})
                  </dd>
                </div>
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-[#98A6B8]">CPU</dt>
                  <dd className="truncate font-mono text-[#EEF2F7]" title={state.hardware.cpuModel}>
                    {state.hardware.cpuCores} cores
                  </dd>
                </div>
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-[#98A6B8]">RAM (available / total)</dt>
                  <dd className="font-mono text-[#EEF2F7] tabular-nums">
                    {formatBytes(state.hardware.availableRamBytes)} / {formatBytes(state.hardware.totalRamBytes)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-[#98A6B8]">Free Disk</dt>
                  <dd className="font-mono text-[#EEF2F7] tabular-nums">
                    {state.hardware.diskFreeBytes !== null ? formatBytes(state.hardware.diskFreeBytes) : 'Unknown'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 py-2">
                  <dt className="text-[#98A6B8]">GPU</dt>
                  <dd className="truncate font-mono text-[#EEF2F7]" title={state.hardware.gpu.model}>
                    {state.hardware.gpu.vramBytes
                      ? `${state.hardware.gpu.model} (${formatBytes(state.hardware.gpu.vramBytes)})`
                      : state.hardware.gpu.vendor === 'unknown'
                        ? 'CPU-only'
                        : state.hardware.gpu.model}
                  </dd>
                </div>
              </dl>
            )}

            {state.dependencies.length > 0 && (
              <div className="border-t border-[#1E2836] pt-3">
                <p className="mb-2 text-xs font-medium text-[#EEF2F7]">Dependency Detection</p>
                <div className="divide-y divide-[#1E2836] text-xs">
                  {state.dependencies.map((dep) => (
                    <div key={dep.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="text-[#98A6B8]">{dep.label}</span>
                      <span className={`font-mono ${dep.installed ? 'text-[#10B981]' : 'text-[#6C7B8F]'}`}>
                        {dep.installed ? dep.version || 'Installed' : 'Not found'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Expandable Advanced Details (Logs + Official Sources + Directories) */}
      <section className="rounded-lg border border-[#1E2836] bg-[#0F141C]">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
          className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-semibold text-[#EEF2F7] hover:bg-[#141B26]"
        >
          <span>Advanced Details, Installation Log &amp; Official Sources ({logs.length} log entries)</span>
          {showAdvanced ? <ChevronUp className="h-4 w-4 text-[#98A6B8]" /> : <ChevronDown className="h-4 w-4 text-[#98A6B8]" />}
        </button>

        {showAdvanced && (
          <div className="space-y-6 border-t border-[#1E2836] p-5">
            {/* Installation log */}
            <div>
              <h3 className="text-xs font-semibold text-[#EEF2F7]">Detailed Installation Log</h3>
              {logs.length === 0 ? (
                <p className="mt-2 text-xs text-[#6C7B8F]">No log entries recorded yet.</p>
              ) : (
                <div className="mt-2 max-h-56 overflow-y-auto rounded border border-[#1E2836] bg-[#080B10] p-3 font-mono text-[11px]">
                  {logs.map((l) => (
                    <div key={l.id} className="border-b border-[#141B26] py-1.5 last:border-b-0">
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
                        [{l.stage}]
                      </span>{' '}
                      <span className="text-[#EEF2F7]">{l.message}</span>
                      {l.detail && <p className="pl-16 text-[#6C7B8F]">{l.detail}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Data Directories */}
            <div>
              <h3 className="text-xs font-semibold text-[#EEF2F7]">Local Application Directories</h3>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {directories.map((d) => (
                  <div key={d.path} className="rounded border border-[#1E2836] bg-[#080B10] px-3 py-2 font-mono text-[11px]">
                    <p className="truncate text-[#EEF2F7]" title={d.path}>
                      {d.path.split(/[\\/]/).slice(-2).join('/')}
                    </p>
                    <p className={d.exists ? 'text-[#10B981]' : 'text-[#6C7B8F]'}>
                      {d.exists ? 'Present' : 'Not created yet'}
                    </p>
                  </div>
                ))}
              </div>
              {state.backupPath && (
                <p className="mt-2 font-mono text-[11px] text-[#6C7B8F]">
                  Latest SQLite backup: {state.backupPath}
                </p>
              )}
            </div>

            {/* Official Download Sources */}
            <div>
              <h3 className="text-xs font-semibold text-[#EEF2F7]">Verified Official Sources</h3>
              <div className="mt-2 overflow-x-auto rounded border border-[#1E2836]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#1E2836] bg-[#080B10] text-[#6C7B8F]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Component</th>
                      <th className="px-4 py-2.5 font-medium">Version Spec</th>
                      <th className="px-4 py-2.5 font-medium">License</th>
                      <th className="px-4 py-2.5 font-medium">Official URL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2836] bg-[#080B10]/60">
                    {officialSources.map((src) => (
                      <tr key={src.id}>
                        <td className="px-4 py-2 font-medium text-[#EEF2F7]">{src.name}</td>
                        <td className="px-4 py-2 font-mono text-[#98A6B8]">{src.versionSpec}</td>
                        <td className="px-4 py-2 text-[#98A6B8]">{src.license}</td>
                        <td className="px-4 py-2 font-mono text-[#22D3EE]">{src.url}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
