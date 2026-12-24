'use client';

import React from 'react';
import type { DashboardBootstrapPayload } from '@/lib/types/cortex';

interface DecisionsViewProps {
  data: DashboardBootstrapPayload;
}

export default function DecisionsView({ data }: DecisionsViewProps) {
  const { decisions } = data;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#1E2836] pb-5">
        <p className="text-xs text-[#98A6B8]">
          Structured reasoning outputs persisted locally · {decisions.length} records
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Decision Monitor</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#98A6B8]">
          Inspect concise explanations, retrieved memory references, candidate actions, confidence, and execution results. Private chain-of-thought is never fabricated.
        </p>
      </div>

      {decisions.length === 0 ? (
        <div className="rounded-lg border border-[#1E2836] bg-[#0F141C] px-6 py-16 text-center">
          <p className="text-base font-medium text-[#EEF2F7]">No decisions recorded yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#98A6B8]">
            Once a local Ollama model is running and selected, reasoning cycles and Console inquiries will log structured decisions here in SQLite.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#1E2836] overflow-hidden rounded-lg border border-[#1E2836] bg-[#0F141C]">
          {decisions.map((d) => (
            <article key={d.id} className="space-y-4 p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="font-mono text-xs text-[#22D3EE]">
                    {d.createdAt.replace('T', ' ').slice(0, 19)} · {d.modelUsed} ·{' '}
                    {d.latencyMs !== null ? `${Math.round(d.latencyMs)} ms` : '—'}
                  </p>
                  <h2 className="mt-1 text-base font-semibold text-[#EEF2F7]">{d.objective}</h2>
                </div>
                <span className="font-mono text-xs capitalize text-[#98A6B8]">
                  Status: {d.status} · Confidence {Math.round(d.confidence * 100)}%
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
                <div>
                  <p className="text-[#6C7B8F]">Situation Summary</p>
                  <p className="mt-1 text-[#EEF2F7]">{d.situationSummary}</p>
                </div>
                <div>
                  <p className="text-[#6C7B8F]">Selected Action</p>
                  <p className="mt-1 font-mono text-[#EEF2F7]">{d.selectedAction}</p>
                </div>
                <div>
                  <p className="text-[#6C7B8F]">Justification</p>
                  <p className="mt-1 text-[#98A6B8]">{d.justification}</p>
                </div>
                <div>
                  <p className="text-[#6C7B8F]">Execution Result</p>
                  <p className="mt-1 font-mono text-[#98A6B8]">{d.executionResult}</p>
                </div>
              </div>

              <div className="border-t border-[#1E2836] pt-3 text-xs text-[#6C7B8F]">
                Candidate actions: {d.candidateActions.join(', ') || 'none'} · Retrieved memory IDs:{' '}
                <span className="font-mono">
                  {d.retrievedMemoryIds.length > 0
                    ? d.retrievedMemoryIds.map((id) => id.slice(0, 8)).join(', ')
                    : 'none'}
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
