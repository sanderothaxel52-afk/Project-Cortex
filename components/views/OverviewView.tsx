'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, HardDrive, RefreshCw, ShieldCheck, Terminal } from 'lucide-react';
import { formatBytes } from '@/lib/config/defaults';
import TrainingControlPanel from '@/components/TrainingControlPanel';
import WindowsInstallerPanel from '@/components/WindowsInstallerPanel';
import type { DashboardBootstrapPayload, NavSection } from '@/lib/types/cortex';

interface OverviewViewProps {
  data: DashboardBootstrapPayload;
  onNavigate: (section: NavSection) => void;
  onRefresh: () => void | Promise<void>;
  isRefreshing: boolean;
}

export default function OverviewView({
  data,
  onNavigate,
  onRefresh,
  isRefreshing,
}: OverviewViewProps) {
  const { settings, metrics, ollama, services, controller, minecraft, learning, decisions, events, goals } = data;
  const activeGoals = goals.filter((g) => g.status === 'active');
  const ramUsedPct =
    metrics.totalMemoryBytes > 0
      ? Math.round((metrics.usedMemoryBytes / metrics.totalMemoryBytes) * 1000) / 10
      : 0;

  const hostResourceChart = [
    { name: 'CPU Load', value: metrics.cpuLoadPercent, fill: '#22D3EE' },
    { name: 'RAM Used', value: ramUsedPct, fill: '#38BDF8' },
  ];

  const latestDecision = decisions[0] ?? null;

  return (
    <div className="space-y-8">
      {/* Top concise workspace header */}
      <div className="flex flex-col gap-4 border-b border-[#1E2836] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <p className="text-xs font-medium tracking-wide text-[#98A6B8]">
            Local cognitive workstation · {settings.offlineLock ? 'Loopback-only lock active' : 'Local network enabled'}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-[#EEF2F7] text-balance sm:text-3xl">
            {settings.agentName} System Overview
          </h1>
          <p className="max-w-2xl text-sm text-[#98A6B8]">
            All inference, SQLite persistence, and environment probes execute locally on this machine. No cloud APIs or external telemetry are active.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 rounded-md border border-[#2B394D] bg-[#0F141C] px-3.5 py-2 text-xs font-medium text-[#EEF2F7] transition-colors hover:border-[#22D3EE] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            {isRefreshing ? 'Refreshing' : 'Probe Services'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('setup')}
            className="inline-flex items-center gap-2 rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8] whitespace-nowrap shrink-0"
          >
            Open Setup Center
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Primary Autonomous Control Deck (START TRAINING / Pause / Stop / Emergency) */}
      <TrainingControlPanel
        runtimeEnvironment={metrics.runtimeEnvironment}
        onStateChange={async () => {
          await onRefresh();
        }}
      />

      {/* Honest Windows 11 Desktop Installer Distribution Panel */}
      <WindowsInstallerPanel compact />

      {/* Primary KPI row — hairline grid, no nested card clutter */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#1E2836] bg-[#1E2836] lg:grid-cols-4">
        <div className="bg-[#0F141C] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#98A6B8]">Controller State</p>
          <p className="mt-2 font-mono text-xl font-semibold capitalize text-[#EEF2F7] tabular-nums sm:text-2xl">
            {controller.status.replace('_', ' ')}
          </p>
          <p className="mt-1.5 text-xs text-[#6C7B8F]">
            Phase {controller.phase} · {controller.mode} mode
          </p>
        </div>

        <div className="bg-[#0F141C] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#98A6B8]">Active Local Model</p>
          <p className="mt-2 truncate font-mono text-lg font-semibold text-[#EEF2F7] sm:text-xl">
            {ollama.reachable && settings.activeReasoningModel
              ? settings.activeReasoningModel
              : ollama.reachable
                ? 'Unselected'
                : 'Offline'}
          </p>
          <p className="mt-1.5 text-xs text-[#6C7B8F]">
            {ollama.reachable
              ? `${ollama.models.length} installed · ${ollama.latencyMs ?? 0} ms probe`
              : 'Ollama not reachable on 127.0.0.1:11434'}
          </p>
        </div>

        <div className="bg-[#0F141C] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#98A6B8]">Persistent Memories</p>
          <p className="mt-2 font-mono text-xl font-semibold text-[#EEF2F7] tabular-nums sm:text-2xl">
            {learning.memoryCounts.total}
          </p>
          <p className="mt-1.5 text-xs text-[#6C7B8F]">
            {learning.memoryCounts.episodic} episodic · {learning.memoryCounts.semantic} semantic · {learning.memoryCounts.procedural} skills
          </p>
        </div>

        <div className="bg-[#0F141C] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#98A6B8]">Minecraft Agent</p>
          <p className="mt-2 font-mono text-lg font-semibold text-[#EEF2F7] sm:text-xl">
            {minecraft.serverConnected ? 'Connected' : 'Disconnected'}
          </p>
          <p className="mt-1.5 text-xs text-[#6C7B8F]">
            Target {minecraft.endpoint} · {minecraft.version}
          </p>
        </div>
      </div>

      {/* Asymmetric two-column operational matrix */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Local services & real probes */}
        <section className="flex flex-col rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-7">
          <div className="flex flex-col gap-2 border-b border-[#1E2836] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#EEF2F7]">Local Service Topology</h2>
              <p className="mt-0.5 text-xs text-[#98A6B8]">
                Live loopback probes across storage, inference, and worker sidecars
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#10B981] whitespace-nowrap shrink-0">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              No cloud links
            </span>
          </div>
          <div className="divide-y divide-[#1E2836]">
            {services.map((svc) => {
              const statusTone =
                svc.status === 'online'
                  ? 'text-[#10B981]'
                  : svc.status === 'offline'
                    ? 'text-[#F59E0B]'
                    : 'text-[#98A6B8]';
              const statusSymbol =
                svc.status === 'online' ? '● Online' : svc.status === 'offline' ? '▲ Offline' : '○ Pending';
              return (
                <div
                  key={svc.id}
                  className="grid grid-cols-1 gap-2 px-5 py-3.5 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-5">
                    <p className="text-sm font-medium text-[#EEF2F7]">{svc.name}</p>
                    <p className="mt-0.5 truncate font-mono text-xs text-[#6C7B8F]">{svc.endpoint}</p>
                  </div>
                  <div className="sm:col-span-5">
                    <p className="text-xs text-[#98A6B8]">{svc.detail}</p>
                  </div>
                  <div className="sm:col-span-2 sm:text-right">
                    <span className={`font-mono text-xs font-medium ${statusTone}`}>{statusSymbol}</span>
                    {svc.latencyMs !== null && svc.status === 'online' && (
                      <p className="font-mono text-[11px] text-[#6C7B8F] tabular-nums">
                        {svc.latencyMs} ms
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Real Host Machine Telemetry */}
        <section className="flex flex-col rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-5">
          <div className="border-b border-[#1E2836] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Host Compute Telemetry</h2>
            <p className="mt-0.5 font-mono text-xs text-[#6C7B8F]">
              {metrics.platform} ({metrics.arch}) · {metrics.cpuCount} cores · Node {metrics.nodeVersion}
            </p>
          </div>
          <div className="flex flex-1 flex-col justify-between p-5">
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={hostResourceChart}
                  layout="vertical"
                  margin={{ top: 4, right: 20, bottom: 4, left: 8 }}
                >
                  <CartesianGrid stroke="#1E2836" horizontal={false} />
                  <XAxis
                    type="number"
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    stroke="#6C7B8F"
                    fontSize={11}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={88}
                    stroke="#98A6B8"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                    contentStyle={{
                      backgroundColor: '#0F141C',
                      border: '1px solid #2B394D',
                      borderRadius: '6px',
                      color: '#EEF2F7',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [`${val}%`, 'Utilization']}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={22}>
                    {hostResourceChart.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#1E2836] pt-4 text-xs">
              <div>
                <p className="text-[#6C7B8F]">System Memory</p>
                <p className="mt-1 font-mono text-sm font-medium text-[#EEF2F7] tabular-nums">
                  {formatBytes(metrics.usedMemoryBytes)} / {formatBytes(metrics.totalMemoryBytes)}
                </p>
              </div>
              <div>
                <p className="text-[#6C7B8F]">SQLite Database</p>
                <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-sm font-medium text-[#EEF2F7] tabular-nums">
                  <HardDrive className="h-3.5 w-3.5 text-[#22D3EE]" />
                  {formatBytes(metrics.sqliteBytes)}
                </p>
              </div>
              <div>
                <p className="text-[#6C7B8F]">Process RSS</p>
                <p className="mt-1 font-mono text-sm font-medium text-[#EEF2F7] tabular-nums">
                  {formatBytes(metrics.processRssBytes)}
                </p>
              </div>
              <div>
                <p className="text-[#6C7B8F]">Active Goals</p>
                <p className="mt-1 font-mono text-sm font-medium text-[#EEF2F7] tabular-nums">
                  {activeGoals.length} active · {learning.goalsCompleted} done
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom row: Latest Decision + Recent Cognitive Events */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#1E2836] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Current Objective &amp; Decision</h2>
            <button
              type="button"
              onClick={() => onNavigate('decisions')}
              className="text-xs font-medium text-[#22D3EE] hover:underline whitespace-nowrap shrink-0"
            >
              Inspect decisions
            </button>
          </div>
          <div className="space-y-4 p-5">
            <div>
              <p className="text-xs text-[#6C7B8F]">Active Objective</p>
              <p className="mt-1 text-sm font-medium text-[#EEF2F7]">
                {controller.activeObjective || activeGoals[0]?.title || 'No active objective assigned'}
              </p>
            </div>
            <div className="border-t border-[#1E2836] pt-4">
              <p className="text-xs text-[#6C7B8F]">Most Recent Decision</p>
              {latestDecision ? (
                <div className="mt-2 space-y-1.5 text-sm">
                  <p className="font-medium text-[#EEF2F7]">{latestDecision.selectedAction}</p>
                  <p className="text-xs text-[#98A6B8]">{latestDecision.justification}</p>
                  <p className="font-mono text-xs text-[#6C7B8F] tabular-nums">
                    {latestDecision.modelUsed} · {latestDecision.latencyMs ?? 0} ms · confidence{' '}
                    {Math.round(latestDecision.confidence * 100)}%
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-xs text-[#98A6B8]">
                  No reasoning decisions recorded yet. Start a local Ollama model and interact via Console to generate verified decisions.
                </p>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3 border-t border-[#1E2836] pt-4 text-xs">
              <div>
                <p className="text-[#6C7B8F]">MC Coords</p>
                <p className="mt-1 font-mono text-[#EEF2F7]">
                  {minecraft.position
                    ? `${minecraft.position.x}, ${minecraft.position.y}, ${minecraft.position.z}`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[#6C7B8F]">Health / Food</p>
                <p className="mt-1 font-mono text-[#EEF2F7]">
                  {minecraft.health !== null ? `${minecraft.health}/20` : '—'} ·{' '}
                  {minecraft.hunger !== null ? `${minecraft.hunger}/20` : '—'}
                </p>
              </div>
              <div>
                <p className="text-[#6C7B8F]">Biome</p>
                <p className="mt-1 font-mono text-[#EEF2F7]">{minecraft.biome || '—'}</p>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#1E2836] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Recent Cognitive Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('brain')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22D3EE] hover:underline whitespace-nowrap shrink-0"
            >
              <Terminal className="h-3.5 w-3.5" />
              Open architecture
            </button>
          </div>
          {events.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#EEF2F7]">No cognitive events logged yet</p>
              <p className="mt-1 max-w-sm text-xs text-[#98A6B8]">
                Events appear here as you create memories, add goals, step the cognitive controller, or test a local Ollama model.
              </p>
            </div>
          ) : (
            <div className="max-h-64 divide-y divide-[#1E2836] overflow-y-auto">
              {events.slice(0, 12).map((evt) => (
                <div key={evt.id} className="flex items-start justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm text-[#EEF2F7]">{evt.summary}</p>
                    <p className="mt-0.5 text-xs text-[#98A6B8]">{evt.detail}</p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] text-[#6C7B8F] tabular-nums">
                    <p
                      className={
                        evt.severity === 'error'
                          ? 'text-[#F43F5E]'
                          : evt.severity === 'warn'
                            ? 'text-[#F59E0B]'
                            : 'text-[#22D3EE]'
                      }
                    >
                      {evt.phase}
                    </p>
                    <p className="mt-0.5">{evt.createdAt.slice(11, 19)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
