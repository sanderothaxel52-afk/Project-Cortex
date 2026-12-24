'use client';

import React, { useMemo, useState } from 'react';
import { COGNITIVE_PHASES } from '@/lib/cognitive/controller';
import {
  OctagonX,
  Pause,
  Play,
  RotateCcw,
  Square,
  StepForward,
} from 'lucide-react';
import type { DashboardBootstrapPayload } from '@/lib/types/cortex';

interface BrainViewProps {
  data: DashboardBootstrapPayload;
  onCommand: (command: 'start' | 'pause' | 'resume' | 'stop' | 'emergency_stop' | 'step' | 'reset') => Promise<void>;
  busy: boolean;
}

interface ModuleNode {
  id: string;
  label: string;
  phase: string;
  x: number;
  y: number;
  role: string;
}

const MODULES: ModuleNode[] = [
  { id: 'perception', label: 'Perception', phase: 'OBSERVE', x: 110, y: 120, role: 'Collects local Minecraft state and operator inputs.' },
  { id: 'working', label: 'Working Memory', phase: 'INTERPRET', x: 295, y: 75, role: 'Bounded scratchpad prioritized by relevance.' },
  { id: 'episodic', label: 'Episodic Memory', phase: 'REMEMBER', x: 295, y: 215, role: 'Permanent timestamped experiences in SQLite.' },
  { id: 'semantic', label: 'Semantic Memory', phase: 'REMEMBER', x: 295, y: 345, role: 'Verified, inferred, and uncertain facts with vectors.' },
  { id: 'procedural', label: 'Procedural Memory', phase: 'LEARN', x: 500, y: 345, role: 'Reusable skills with preconditions and success rates.' },
  { id: 'reasoning', label: 'Reasoning Engine', phase: 'REASON', x: 500, y: 120, role: 'Calls local Ollama model for multi-step decisions.' },
  { id: 'goals', label: 'Goal Management', phase: 'PLAN', x: 705, y: 75, role: 'Hierarchical goals ranked deterministically.' },
  { id: 'planning', label: 'Planning', phase: 'PLAN', x: 705, y: 215, role: 'Decomposes objectives into candidate actions.' },
  { id: 'action', label: 'Action Execution', phase: 'ACT', x: 890, y: 145, role: 'Dispatches validated commands to local worker.' },
  { id: 'reflection', label: 'Reflection', phase: 'EVALUATE', x: 705, y: 345, role: 'Evaluates outcomes and updates memories or skills.' },
];

const EDGES: Array<[string, string]> = [
  ['perception', 'working'],
  ['perception', 'episodic'],
  ['working', 'reasoning'],
  ['episodic', 'reasoning'],
  ['semantic', 'reasoning'],
  ['goals', 'planning'],
  ['reasoning', 'goals'],
  ['reasoning', 'planning'],
  ['planning', 'action'],
  ['action', 'reflection'],
  ['reflection', 'episodic'],
  ['reflection', 'semantic'],
  ['reflection', 'procedural'],
  ['procedural', 'planning'],
];

export default function BrainView({ data, onCommand, busy }: BrainViewProps) {
  const { controller, settings, ollama, minecraft, learning, goals, decisions, events } = data;
  const [selectedId, setSelectedId] = useState<string>('reasoning');

  const nodePositions = useMemo(() => {
    return new Map(MODULES.map((m) => [m.id, m]));
  }, []);

  const selectedModule = MODULES.find((m) => m.id === selectedId) ?? MODULES[0];

  const getModuleMetrics = (id: string): { status: string; lines: Array<{ label: string; value: string }> } => {
    switch (id) {
      case 'perception':
        return {
          status: minecraft.serverConnected ? 'Streaming' : 'Awaiting Worker',
          lines: [
            { label: 'Minecraft target', value: minecraft.endpoint },
            { label: 'Live observations', value: minecraft.serverConnected ? 'Active' : 'None (disconnected)' },
            { label: 'Last tick', value: controller.lastTickAt ? controller.lastTickAt.slice(11, 19) : 'Never' },
          ],
        };
      case 'working':
        return {
          status: controller.workingMemory.length > 0 ? 'Populated' : 'Empty',
          lines: [
            { label: 'Capacity used', value: `${controller.workingMemory.length} / ${settings.workingMemoryCapacity}` },
            { label: 'Eviction policy', value: 'Relevance-weighted' },
            { label: 'Active objective', value: controller.activeObjective || 'None' },
          ],
        };
      case 'episodic':
        return {
          status: 'SQLite Ready',
          lines: [
            { label: 'Stored experiences', value: String(learning.memoryCounts.episodic) },
            { label: 'Successful outcomes', value: String(learning.successfulTasks) },
            { label: 'Failed outcomes', value: String(learning.failedTasks) },
          ],
        };
      case 'semantic':
        return {
          status: 'SQLite Ready',
          lines: [
            { label: 'Stored facts', value: String(learning.memoryCounts.semantic) },
            { label: 'Vector mode', value: settings.activeEmbeddingModel ? `Ollama (${settings.activeEmbeddingModel})` : 'Local lexical hash (64-dim)' },
            { label: 'Verified facts', value: String(data.semanticMemories.filter((s) => s.epistemicStatus === 'verified').length) },
          ],
        };
      case 'procedural':
        return {
          status: 'SQLite Ready',
          lines: [
            { label: 'Registered skills', value: String(learning.memoryCounts.procedural) },
            { label: 'Avg attempts', value: learning.skillStats.length > 0 ? (learning.skillStats.reduce((a, s) => a + s.attempts, 0) / learning.skillStats.length).toFixed(1) : '0.0' },
          ],
        };
      case 'reasoning':
        return {
          status: ollama.reachable && settings.activeReasoningModel ? 'Model Ready' : 'Model Offline',
          lines: [
            { label: 'Endpoint', value: ollama.baseUrl },
            { label: 'Selected model', value: settings.activeReasoningModel || 'None selected' },
            { label: 'Context / Temp', value: `${settings.contextLength} / ${settings.temperature}` },
          ],
        };
      case 'goals':
        return {
          status: goals.some((g) => g.status === 'active') ? 'Active Queue' : 'Empty',
          lines: [
            { label: 'Active goals', value: String(learning.goalsActive) },
            { label: 'Completed goals', value: String(learning.goalsCompleted) },
            { label: 'Total goals', value: String(goals.length) },
          ],
        };
      case 'planning':
        return {
          status: decisions.length > 0 ? 'History Present' : 'Idle',
          lines: [
            { label: 'Decisions recorded', value: String(decisions.length) },
            { label: 'Operating mode', value: controller.mode },
            { label: 'Loop cycle', value: String(controller.cycleCount) },
          ],
        };
      case 'action':
        return {
          status: minecraft.workerConnected ? 'Worker Ready' : 'Worker Offline',
          lines: [
            { label: 'Mineflayer bridge', value: settings.minecraftWorkerUrl },
            { label: 'Safety policy', value: controller.status === 'emergency_stopped' ? 'LOCKED (Emergency Stop)' : 'Validated before execution' },
          ],
        };
      default:
        return {
          status: events.length > 0 ? 'Logging' : 'Idle',
          lines: [
            { label: 'Logged events', value: String(events.length) },
            { label: 'RL episodes', value: String(learning.trainingEpisodes) },
          ],
        };
    }
  };

  const inspected = getModuleMetrics(selectedModule.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#1E2836] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs text-[#98A6B8]">
            Modular cognitive loop · Cycle {controller.cycleCount} · Current phase {controller.phase}
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Cognitive Architecture</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || controller.status === 'emergency_stopped'}
            onClick={() => onCommand(controller.status === 'running' ? 'pause' : controller.status === 'paused' ? 'resume' : 'start')}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#22D3EE] px-3.5 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {controller.status === 'running' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {controller.status === 'running' ? 'Pause' : controller.status === 'paused' ? 'Resume' : 'Start Loop'}
          </button>
          <button
            type="button"
            disabled={busy || controller.status === 'emergency_stopped'}
            onClick={() => onCommand('step')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#0F141C] px-3.5 py-2 text-xs font-medium text-[#EEF2F7] transition-colors hover:border-[#22D3EE] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <StepForward className="h-3.5 w-3.5" />
            Step Phase
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onCommand('stop')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#0F141C] px-3 py-2 text-xs font-medium text-[#EEF2F7] transition-colors hover:border-[#98A6B8] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Square className="h-3.5 w-3.5" />
            Stop
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onCommand('emergency_stop')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#F43F5E]/50 bg-[#F43F5E]/10 px-3 py-2 text-xs font-semibold text-[#F43F5E] transition-colors hover:bg-[#F43F5E]/20 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <OctagonX className="h-3.5 w-3.5" />
            Emergency Stop
          </button>
          {controller.status === 'emergency_stopped' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onCommand('reset')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#141B26] px-3 py-2 text-xs font-medium text-[#EEF2F7] transition-colors hover:border-[#22D3EE] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Phase progression strip */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#1E2836] bg-[#0F141C] p-3">
        {COGNITIVE_PHASES.map((phase, idx) => {
          const isActive = controller.phase === phase;
          return (
            <React.Fragment key={phase}>
              <span
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-medium tracking-wide ${
                  isActive
                    ? 'bg-[#22D3EE] text-[#080B10]'
                    : 'text-[#98A6B8]'
                }`}
              >
                {phase}
              </span>
              {idx < COGNITIVE_PHASES.length - 1 && (
                <span aria-hidden="true" className="text-xs text-[#6C7B8F]">
                  →
                </span>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Interactive SVG schematic + side inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-x-auto rounded-lg border border-[#1E2836] bg-[#0B0F16] p-4 lg:col-span-8">
          <svg
            viewBox="0 0 1000 420"
            className="h-auto w-full min-w-[680px]"
            role="img"
            aria-label="Project Cortex modular cognitive architecture diagram"
          >
            <defs>
              <marker
                id="arrowHead"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon points="0 0, 8 3, 0 6" fill="#2B394D" />
              </marker>
              <marker
                id="arrowHeadActive"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon points="0 0, 8 3, 0 6" fill="#22D3EE" />
              </marker>
            </defs>

            {/* Connecting links */}
            {EDGES.map(([fromId, toId]) => {
              const from = nodePositions.get(fromId);
              const to = nodePositions.get(toId);
              if (!from || !to) return null;
              const isSelectedEdge = fromId === selectedId || toId === selectedId;
              return (
                <line
                  key={`${fromId}-${toId}`}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={isSelectedEdge ? '#22D3EE' : '#243041'}
                  strokeWidth={isSelectedEdge ? 2 : 1.25}
                  markerEnd={isSelectedEdge ? 'url(#arrowHeadActive)' : 'url(#arrowHead)'}
                  opacity={isSelectedEdge ? 0.95 : 0.75}
                />
              );
            })}

            {/* Clickable module nodes */}
            {MODULES.map((mod) => {
              const isSelected = mod.id === selectedId;
              const isPhaseActive = mod.phase === controller.phase;
              const nodeW = 152;
              const nodeH = 56;
              return (
                <g
                  key={mod.id}
                  transform={`translate(${mod.x - nodeW / 2}, ${mod.y - nodeH / 2})`}
                  onClick={() => setSelectedId(mod.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(mod.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${mod.label} module`}
                  className="cursor-pointer focus:outline-none"
                >
                  <rect
                    width={nodeW}
                    height={nodeH}
                    rx={6}
                    fill={isSelected ? '#142230' : '#0F141C'}
                    stroke={isSelected ? '#22D3EE' : isPhaseActive ? '#38BDF8' : '#2B394D'}
                    strokeWidth={isSelected ? 2 : 1.2}
                  />
                  <text
                    x={nodeW / 2}
                    y={24}
                    textAnchor="middle"
                    fill="#EEF2F7"
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="Segoe UI, system-ui, sans-serif"
                  >
                    {mod.label}
                  </text>
                  <text
                    x={nodeW / 2}
                    y={42}
                    textAnchor="middle"
                    fill={isPhaseActive ? '#22D3EE' : '#6C7B8F'}
                    fontSize="10"
                    fontFamily="Cascadia Mono, Consolas, monospace"
                  >
                    {mod.phase}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <aside className="flex flex-col justify-between rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-4">
          <div className="space-y-4">
            <div className="border-b border-[#1E2836] pb-3">
              <p className="font-mono text-xs text-[#22D3EE]">{selectedModule.phase}</p>
              <h2 className="mt-1 text-lg font-semibold text-[#EEF2F7]">{selectedModule.label}</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#98A6B8]">{selectedModule.role}</p>
            </div>
            <div>
              <p className="text-xs text-[#6C7B8F]">Current State</p>
              <p className="mt-1 font-mono text-sm font-medium text-[#EEF2F7]">{inspected.status}</p>
            </div>
            <div className="divide-y divide-[#1E2836] border-t border-[#1E2836]">
              {inspected.lines.map((line) => (
                <div key={line.label} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                  <span className="text-[#98A6B8]">{line.label}</span>
                  <span className="text-right font-mono text-[#EEF2F7]">{line.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 border-t border-[#1E2836] pt-4">
            <p className="text-xs font-medium text-[#EEF2F7]">Working Memory Workspace</p>
            {controller.workingMemory.length === 0 ? (
              <p className="mt-1.5 text-xs text-[#6C7B8F]">
                Empty. Create an active goal and click Step Phase to populate the bounded workspace.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {controller.workingMemory.map((item) => (
                  <li key={item.id} className="border-b border-[#1E2836] pb-2 text-xs last:border-b-0">
                    <p className="font-medium text-[#EEF2F7]">{item.label}</p>
                    <p className="mt-0.5 text-[#98A6B8]">{item.content}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
