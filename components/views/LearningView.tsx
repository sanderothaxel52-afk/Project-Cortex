'use client';

import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardBootstrapPayload } from '@/lib/types/cortex';

interface LearningViewProps {
  data: DashboardBootstrapPayload;
}

export default function LearningView({ data }: LearningViewProps) {
  const { learning } = data;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#1E2836] pb-5">
        <p className="text-xs text-[#98A6B8]">
          Empirical SQLite records only · Zero fabricated training curves
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Learning Analytics</h1>
      </div>

      {/* Real numeric counters */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#1E2836] bg-[#1E2836] lg:grid-cols-4">
        <div className="bg-[#0F141C] p-5">
          <p className="text-xs text-[#98A6B8]">Task Outcomes</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#EEF2F7] tabular-nums">
            {learning.successfulTasks} / {learning.totalTasks}
          </p>
          <p className="mt-1 text-xs text-[#6C7B8F]">{learning.failedTasks} failed experiences</p>
        </div>
        <div className="bg-[#0F141C] p-5">
          <p className="text-xs text-[#98A6B8]">Goals Completed</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#EEF2F7] tabular-nums">
            {learning.goalsCompleted}
          </p>
          <p className="mt-1 text-xs text-[#6C7B8F]">{learning.goalsActive} currently active</p>
        </div>
        <div className="bg-[#0F141C] p-5">
          <p className="text-xs text-[#98A6B8]">RL Training Episodes</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#EEF2F7] tabular-nums">
            {learning.trainingEpisodes}
          </p>
          <p className="mt-1 text-xs text-[#6C7B8F]">
            Python worker {learning.workerConnected ? 'online' : 'offline'}
          </p>
        </div>
        <div className="bg-[#0F141C] p-5">
          <p className="text-xs text-[#98A6B8]">Agent Deaths / Distance</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#EEF2F7] tabular-nums">
            {learning.deaths} / {learning.explorationDistance} m
          </p>
          <p className="mt-1 text-xs text-[#6C7B8F]">Populated by Minecraft worker</p>
        </div>
      </div>

      {/* Charts backed strictly by SQLite */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] p-5">
          <h2 className="text-sm font-semibold text-[#EEF2F7]">Memory Growth Over Time</h2>
          <p className="mt-0.5 text-xs text-[#98A6B8]">
            Cumulative episodic, semantic, and procedural records in local SQLite
          </p>
          <div className="mt-4 h-60 w-full">
            {learning.memoryGrowthSeries.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded border border-[#1E2836] bg-[#080B10] px-6 text-center text-xs text-[#6C7B8F]">
                No memory records yet. Add records in Memory Explorer to plot real growth over time.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={learning.memoryGrowthSeries}>
                  <CartesianGrid stroke="#1E2836" strokeDasharray="3 3" />
                  <XAxis dataKey="date" stroke="#6C7B8F" fontSize={11} />
                  <YAxis stroke="#6C7B8F" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F141C',
                      border: '1px solid #2B394D',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="episodic" stackId="1" stroke="#22D3EE" fill="#22D3EE" fillOpacity={0.25} />
                  <Area type="monotone" dataKey="semantic" stackId="1" stroke="#10B981" fill="#10B981" fillOpacity={0.2} />
                  <Area type="monotone" dataKey="procedural" stackId="1" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] p-5">
          <h2 className="text-sm font-semibold text-[#EEF2F7]">Local Inference Latency</h2>
          <p className="mt-0.5 text-xs text-[#98A6B8]">
            Measured response times from loopback Ollama calls (ms)
          </p>
          <div className="mt-4 h-60 w-full">
            {learning.latencySeries.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded border border-[#1E2836] bg-[#080B10] px-6 text-center text-xs text-[#6C7B8F]">
                No local Ollama inference calls recorded yet. Real latency points appear automatically after model replies.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={learning.latencySeries}>
                  <CartesianGrid stroke="#1E2836" strokeDasharray="3 3" />
                  <XAxis dataKey="timestamp" stroke="#6C7B8F" fontSize={11} />
                  <YAxis stroke="#6C7B8F" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F141C',
                      border: '1px solid #2B394D',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [`${val} ms`, 'Latency']}
                  />
                  <Line type="monotone" dataKey="latencyMs" stroke="#22D3EE" strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Skill Performance + Python RL Subsystem note */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-7">
          <div className="border-b border-[#1E2836] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Procedural Skill Performance</h2>
          </div>
          {learning.skillStats.length === 0 ? (
            <p className="px-5 py-10 text-center text-xs text-[#6C7B8F]">
              No procedural skills registered yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1E2836] text-[#6C7B8F]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Skill</th>
                    <th className="px-4 py-3 font-medium">Version</th>
                    <th className="px-4 py-3 text-right font-medium">Attempts</th>
                    <th className="px-5 py-3 text-right font-medium">Success Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2836]">
                  {learning.skillStats.map((s) => (
                    <tr key={s.id}>
                      <td className="px-5 py-3 text-[#EEF2F7]">{s.name}</td>
                      <td className="px-4 py-3 font-mono text-[#98A6B8]">v{s.version}</td>
                      <td className="px-4 py-3 text-right font-mono text-[#98A6B8] tabular-nums">
                        {s.attempts}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-[#EEF2F7] tabular-nums">
                        {s.attempts > 0 ? `${s.successRate.toFixed(1)}%` : 'Untested'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-[#EEF2F7]">Reinforcement Learning Service</h2>
          <p className="mt-1 font-mono text-xs text-[#F59E0B]">
            {learning.workerConnected ? '● Connected' : '▲ Offline'} · {learning.workerEndpoint}
          </p>
          <p className="mt-3 text-xs leading-relaxed text-[#98A6B8]">
            {learning.statusMessage}
          </p>
          <p className="mt-3 text-xs leading-relaxed text-[#6C7B8F]">
            The optional PyTorch + Gymnasium + NumPy training worker runs as a separate local process so policy gradient updates stay decoupled from language-model reasoning.
          </p>
        </section>
      </div>
    </div>
  );
}
