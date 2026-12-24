'use client';

import React, { useState } from 'react';
import { Save, ShieldCheck, Wrench } from 'lucide-react';
import { formatBytes } from '@/lib/config/defaults';
import { TAURI_IPC_COMMANDS } from '@/lib/platform/bridge';
import WindowsInstallerPanel from '@/components/WindowsInstallerPanel';
import type { CortexSettings, DashboardBootstrapPayload } from '@/lib/types/cortex';

interface SettingsViewProps {
  data: DashboardBootstrapPayload;
  onSaveSettings: (patch: Partial<CortexSettings>) => Promise<void>;
  onOpenSetup?: () => void;
}

export default function SettingsView({ data, onSaveSettings, onOpenSetup }: SettingsViewProps) {
  const { settings, metrics, services } = data;
  const [agentName, setAgentName] = useState(settings.agentName);
  const [agentPersona, setAgentPersona] = useState(settings.agentPersona);
  const [offlineLock, setOfflineLock] = useState(settings.offlineLock);
  const [workingMemoryCapacity, setWorkingMemoryCapacity] = useState(settings.workingMemoryCapacity);
  const [pythonWorkerUrl, setPythonWorkerUrl] = useState(settings.pythonWorkerUrl);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveSettings({
        agentName: agentName.trim(),
        agentPersona: agentPersona.trim(),
        offlineLock,
        workingMemoryCapacity,
        pythonWorkerUrl: pythonWorkerUrl.trim(),
      });
      setFeedback({ tone: 'ok', text: 'Saved local privacy and identity settings to SQLite.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#1E2836] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs text-[#98A6B8]">
            Offline policy, identity, and Tauri 2 native wrapper boundary
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Settings &amp; Packaging</h1>
        </div>
        {onOpenSetup && (
          <button
            type="button"
            onClick={onOpenSetup}
            className="inline-flex items-center gap-2 self-start rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/10 px-3.5 py-2 text-xs font-semibold text-[#22D3EE] transition-colors hover:bg-[#22D3EE]/20 whitespace-nowrap shrink-0 sm:self-auto"
          >
            <Wrench className="h-3.5 w-3.5" />
            Open Setup Center
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-4 py-2.5 text-xs ${
            feedback.tone === 'ok'
              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
              : 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#F43F5E]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSave}
          className="space-y-5 rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-7"
        >
          <div className="border-b border-[#1E2836] pb-3">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Agent Identity &amp; Privacy</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="agent-name" className="text-xs text-[#98A6B8]">Agent Name</label>
              <input
                id="agent-name"
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="wm-cap" className="text-xs text-[#98A6B8]">Working Memory Capacity</label>
              <input
                id="wm-cap"
                type="number"
                min={4}
                max={64}
                value={workingMemoryCapacity}
                onChange={(e) => setWorkingMemoryCapacity(Number(e.target.value))}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="agent-persona" className="text-xs text-[#98A6B8]">Configurable Persona</label>
            <textarea
              id="agent-persona"
              rows={3}
              value={agentPersona}
              onChange={(e) => setAgentPersona(e.target.value)}
              className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
            />
            <p className="text-[11px] text-[#6C7B8F]">
              Persona never overrides system honesty rules or fabricates memories/actions.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="py-worker-url" className="text-xs text-[#98A6B8]">
              Optional Python RL Worker Endpoint (loopback only)
            </label>
            <input
              id="py-worker-url"
              value={pythonWorkerUrl}
              onChange={(e) => setPythonWorkerUrl(e.target.value)}
              className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-[#1E2836] bg-[#080B10] p-4">
            <input
              type="checkbox"
              checked={offlineLock}
              onChange={(e) => setOfflineLock(e.target.checked)}
              className="mt-0.5 accent-[#10B981]"
            />
            <div className="text-xs">
              <p className="font-semibold text-[#EEF2F7]">Enforce Offline / Loopback-Only Lock</p>
              <p className="mt-0.5 text-[#98A6B8]">
                Rejects all non-loopback endpoints for inference and worker probes. No telemetry, analytics, or external API calls are emitted.
              </p>
            </div>
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>

        <section className="space-y-4 rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-[#1E2836] pb-3">
            <ShieldCheck className="h-4 w-4 text-[#10B981]" />
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Local Storage &amp; Privacy Verification</h2>
          </div>

          <dl className="divide-y divide-[#1E2836] text-xs">
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-[#98A6B8]">Runtime</dt>
              <dd className="font-mono text-[#EEF2F7]">Web-Local Workbench (Phase 1–4)</dd>
            </div>
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-[#98A6B8]">Data directory</dt>
              <dd className="truncate font-mono text-[#EEF2F7]" title={metrics.dataDirectory}>
                {metrics.dataDirectory}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-[#98A6B8]">SQLite file size</dt>
              <dd className="font-mono text-[#EEF2F7] tabular-nums">{formatBytes(metrics.sqliteBytes)}</dd>
            </div>
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-[#98A6B8]">External fonts / CDN</dt>
              <dd className="font-mono text-[#10B981]">None (local system stack)</dd>
            </div>
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-[#98A6B8]">Cloud AI fallback</dt>
              <dd className="font-mono text-[#10B981]">Disabled</dd>
            </div>
            <div className="flex justify-between gap-3 py-2.5">
              <dt className="text-[#98A6B8]">Active local services</dt>
              <dd className="font-mono text-[#EEF2F7] tabular-nums">
                {services.filter((s) => s.status === 'online').length} / {services.length}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Windows Installer Distribution Panel */}
      <WindowsInstallerPanel />

      {/* Tauri 2 IPC Contract Table */}
      <section className="rounded-lg border border-[#1E2836] bg-[#0F141C]">
        <div className="border-b border-[#1E2836] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#EEF2F7]">Tauri 2 Native Packaging Interface</h2>
          <p className="mt-0.5 text-xs text-[#98A6B8]">
            The Rust backend scaffold lives in <span className="font-mono text-[#EEF2F7]">src-tauri/</span> with strict allowlisted IPC commands and no unrestricted shell access. See <span className="font-mono text-[#EEF2F7]">docs/WINDOWS_INSTALLER_BUILD.md</span> to build the Windows 11 NSIS installer locally.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1E2836] text-[#6C7B8F]">
              <tr>
                <th className="px-5 py-3 font-medium">Rust IPC Command</th>
                <th className="px-4 py-3 font-medium">Target Subsystem</th>
                <th className="px-5 py-3 font-medium">Responsibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2836]">
              {TAURI_IPC_COMMANDS.map((cmd) => (
                <tr key={cmd.command}>
                  <td className="px-5 py-3 font-mono text-[#22D3EE]">{cmd.command}</td>
                  <td className="px-4 py-3 text-[#EEF2F7]">{cmd.service}</td>
                  <td className="px-5 py-3 text-[#98A6B8]">{cmd.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
