'use client';

import React, { useMemo, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import type { DashboardBootstrapPayload, GoalOrigin, GoalStatus, GoalTier } from '@/lib/types/cortex';

interface GoalsViewProps {
  data: DashboardBootstrapPayload;
  onRefresh: () => Promise<void>;
}

export default function GoalsView({ data, onRefresh }: GoalsViewProps) {
  const [filter, setFilter] = useState<'all' | GoalStatus | GoalOrigin>('all');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tier, setTier] = useState<GoalTier>('immediate');
  const [parentId, setParentId] = useState<string>('');
  const [importance, setImportance] = useState(0.8);
  const [urgency, setUrgency] = useState(0.6);
  const [feasibility, setFeasibility] = useState(0.75);
  const [risk, setRisk] = useState(0.2);
  const [resourceReadiness, setResourceReadiness] = useState(0.5);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredGoals = useMemo(() => {
    return data.goals.filter((g) => {
      if (filter === 'all') return true;
      if (filter === 'human' || filter === 'ai') return g.origin === filter;
      return g.status === filter;
    });
  }, [data.goals, filter]);

  const rootGoals = useMemo(
    () => filteredGoals.filter((g) => !g.parentId || !filteredGoals.some((p) => p.id === g.parentId)),
    [filteredGoals],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, typeof filteredGoals>();
    for (const g of filteredGoals) {
      if (!g.parentId) continue;
      const list = map.get(g.parentId) ?? [];
      list.push(g);
      map.set(g.parentId, list);
    }
    return map;
  }, [filteredGoals]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          tier,
          origin: 'human',
          status: 'active',
          progress: 0,
          parentId: parentId || null,
          importance,
          urgency,
          feasibility,
          risk,
          resourceReadiness,
          dependencies: [],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create goal.');
      setTitle('');
      setDescription('');
      setParentId('');
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save goal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatch = async (id: string, patch: Partial<typeof data.goals[number]>) => {
    await fetch('/api/goals', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...patch }),
    });
    await onRefresh();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/goals?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await onRefresh();
  };

  const renderGoalRow = (g: typeof data.goals[number], depth = 0) => {
    const children = childrenByParent.get(g.id) ?? [];
    return (
      <React.Fragment key={g.id}>
        <div
          className="space-y-2.5 border-b border-[#1E2836] p-5 last:border-b-0"
          style={depth > 0 ? { paddingLeft: `${Math.min(depth * 28 + 20, 104)}px` } : undefined}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="font-mono text-[11px] text-[#6C7B8F]">
                {g.tier.replace('_', ' ')} · {g.origin === 'human' ? 'Human-assigned' : 'AI-generated'} ·{' '}
                <span
                  className={
                    g.status === 'completed'
                      ? 'text-[#10B981]'
                      : g.status === 'abandoned'
                        ? 'text-[#F43F5E]'
                        : g.status === 'blocked'
                          ? 'text-[#F59E0B]'
                          : 'text-[#22D3EE]'
                  }
                >
                  {g.status}
                </span>
              </p>
              <h3 className="mt-1 text-sm font-semibold text-[#EEF2F7]">{g.title}</h3>
              {g.description && <p className="mt-0.5 text-xs text-[#98A6B8]">{g.description}</p>}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-xs font-semibold text-[#EEF2F7] tabular-nums">
                Priority {g.priorityScore.toFixed(1)}
              </span>
              {g.status === 'active' && (
                <button
                  type="button"
                  onClick={() => handlePatch(g.id, { status: 'completed', progress: 100 })}
                  aria-label={`Mark goal ${g.title} completed`}
                  className="inline-flex items-center gap-1 rounded border border-[#10B981]/40 px-2.5 py-1 text-[11px] font-medium text-[#10B981] hover:bg-[#10B981]/10"
                >
                  <Check className="h-3 w-3" />
                  Complete
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDelete(g.id)}
                aria-label={`Delete goal ${g.title}`}
                className="rounded p-1.5 text-[#6C7B8F] hover:bg-[#1E2836] hover:text-[#F43F5E]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#6C7B8F]">
            <label className="flex items-center gap-2">
              <span className="font-mono tabular-nums">Progress {Math.round(g.progress)}%</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={g.progress}
                onChange={(e) => handlePatch(g.id, { progress: Number(e.target.value) })}
                className="w-28 accent-[#22D3EE]"
                aria-label={`Progress for ${g.title}`}
              />
            </label>
            <span className="font-mono text-[11px] tabular-nums">
              Imp {g.importance.toFixed(2)} · Urg {g.urgency.toFixed(2)} · Feas {g.feasibility.toFixed(2)} · Risk{' '}
              {g.risk.toFixed(2)} · Ready {g.resourceReadiness.toFixed(2)}
            </span>
          </div>
        </div>
        {children.map((child) => renderGoalRow(child, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#1E2836] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs text-[#98A6B8]">
            Hierarchical SQLite objective tree · {data.goals.filter((g) => g.status === 'active').length} active
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Goal Manager</h1>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8] whitespace-nowrap shrink-0"
        >
          {showForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {showForm ? 'Close Form' : 'New Goal'}
        </button>
      </div>

      {/* Filters */}
      <div className="inline-flex flex-wrap gap-1 rounded-md border border-[#1E2836] bg-[#0F141C] p-1">
        {(['all', 'active', 'completed', 'abandoned', 'human', 'ai'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded px-3 py-1.5 text-xs font-medium capitalize whitespace-nowrap shrink-0 ${
              filter === f ? 'bg-[#1D2838] text-[#EEF2F7]' : 'text-[#98A6B8] hover:text-[#EEF2F7]'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="space-y-4 rounded-lg border border-[#2B394D] bg-[#0F141C] p-5">
          <h2 className="text-sm font-semibold text-[#EEF2F7]">Create Hierarchical Goal</h2>
          {error && <p className="text-xs text-[#F43F5E]">{error}</p>}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="goal-title" className="text-xs text-[#98A6B8]">Title *</label>
              <input
                id="goal-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Establish base camp shelter"
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="goal-tier" className="text-xs text-[#98A6B8]">Tier</label>
                <select
                  id="goal-tier"
                  value={tier}
                  onChange={(e) => setTier(e.target.value as GoalTier)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                >
                  <option value="long_term">Long-term</option>
                  <option value="medium_term">Medium-term</option>
                  <option value="immediate">Immediate</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="exploration">Exploration</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="goal-parent" className="text-xs text-[#98A6B8]">Parent goal</label>
                <select
                  id="goal-parent"
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                >
                  <option value="">None (top-level)</option>
                  {data.goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="goal-desc" className="text-xs text-[#98A6B8]">Description</label>
              <input
                id="goal-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Success criteria and resource constraints"
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-[#1E2836] pt-4 text-xs md:grid-cols-5">
            {[
              { label: 'Importance', val: importance, set: setImportance },
              { label: 'Urgency', val: urgency, set: setUrgency },
              { label: 'Feasibility', val: feasibility, set: setFeasibility },
              { label: 'Risk', val: risk, set: setRisk },
              { label: 'Readiness', val: resourceReadiness, set: setResourceReadiness },
            ].map((field) => (
              <label key={field.label} className="space-y-1">
                <span className="font-mono text-[#98A6B8]">
                  {field.label} {field.val.toFixed(2)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={field.val}
                  onChange={(e) => field.set(Number(e.target.value))}
                  className="w-full accent-[#22D3EE]"
                />
              </label>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md border border-[#2B394D] px-4 py-2 text-xs text-[#98A6B8] hover:text-[#EEF2F7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8] disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Create Goal'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-lg border border-[#1E2836] bg-[#0F141C]">
        {rootGoals.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-sm font-medium text-[#EEF2F7]">No goals match this view</p>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-[#98A6B8]">
              Assign a long-term or immediate goal. The cognitive controller ranks active goals deterministically by importance, urgency, feasibility, readiness, and risk.
            </p>
          </div>
        ) : (
          rootGoals.map((g) => renderGoalRow(g, 0))
        )}
      </div>
    </div>
  );
}
