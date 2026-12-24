'use client';

import React, { useMemo, useState } from 'react';
import { Layers, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  DashboardBootstrapPayload,
  EpistemicStatus,
  MemoryKind,
} from '@/lib/types/cortex';

interface MemoriesViewProps {
  data: DashboardBootstrapPayload;
  onRefresh: () => Promise<void>;
}

export default function MemoriesView({ data, onRefresh }: MemoriesViewProps) {
  const [tab, setTab] = useState<MemoryKind>('episodic');
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [consolidationReport, setConsolidationReport] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<{
    episodic: typeof data.episodicMemories;
    semantic: typeof data.semanticMemories;
    procedural: typeof data.proceduralSkills;
    scores?: {
      episodic?: Record<string, { score: number; reason: string }>;
      semantic?: Record<string, { score: number; reason: string }>;
    };
  } | null>(null);

  // Episodic form fields
  const [situation, setSituation] = useState('');
  const [context, setContext] = useState('');
  const [actionsText, setActionsText] = useState('');
  const [outcome, setOutcome] = useState('');
  const [success, setSuccess] = useState(true);
  const [lessons, setLessons] = useState('');
  const [location, setLocation] = useState('');

  // Semantic form fields
  const [concept, setConcept] = useState('');
  const [fact, setFact] = useState('');
  const [relationship, setRelationship] = useState('');
  const [epistemicStatus, setEpistemicStatus] = useState<EpistemicStatus>('verified');
  const [source, setSource] = useState('operator');

  // Procedural form fields
  const [skillName, setSkillName] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [preconditionsText, setPreconditionsText] = useState('');
  const [resourcesText, setResourcesText] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [expectedOutcome, setExpectedOutcome] = useState('');

  // Shared scoring
  const [confidence, setConfidence] = useState(0.8);
  const [importance, setImportance] = useState(0.7);
  const [tagsText, setTagsText] = useState('');

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await fetch(`/api/memories?q=${encodeURIComponent(query.trim())}`, { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setSearchResults(json);
    }
  };

  const resetForms = () => {
    setSituation('');
    setContext('');
    setActionsText('');
    setOutcome('');
    setLessons('');
    setLocation('');
    setConcept('');
    setFact('');
    setRelationship('');
    setSkillName('');
    setSkillDesc('');
    setPreconditionsText('');
    setResourcesText('');
    setStepsText('');
    setExpectedOutcome('');
    setTagsText('');
    setConfidence(0.8);
    setImportance(0.7);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      const payload =
        tab === 'episodic'
          ? {
              situation: situation.trim(),
              context: context.trim(),
              actions: actionsText.split('\n').map((s) => s.trim()).filter(Boolean),
              outcome: outcome.trim(),
              success,
              lessons: lessons.trim(),
              location: location.trim(),
              confidence,
              importance,
              tags,
            }
          : tab === 'semantic'
            ? {
                concept: concept.trim(),
                fact: fact.trim(),
                relationship: relationship.trim(),
                epistemicStatus,
                source: source.trim() || 'operator',
                confidence,
                importance,
                tags,
              }
            : {
                name: skillName.trim(),
                description: skillDesc.trim(),
                preconditions: preconditionsText.split('\n').map((s) => s.trim()).filter(Boolean),
                requiredResources: resourcesText.split(',').map((s) => s.trim()).filter(Boolean),
                procedureSteps: stepsText.split('\n').map((s) => s.trim()).filter(Boolean),
                expectedOutcome: expectedOutcome.trim(),
                failureConditions: [],
                attempts: 0,
                successes: 0,
                version: 1,
                confidence,
                importance,
                tags,
              };

      const res = await fetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: tab, payload }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save memory.');

      setFeedback({ tone: 'ok', text: `Saved ${tab} record to local SQLite.` });
      resetForms();
      setShowForm(false);
      setSearchResults(null);
      await onRefresh();
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save record.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (kind: MemoryKind, id: string) => {
    const res = await fetch(`/api/memories?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setFeedback({ tone: 'ok', text: `Deleted ${kind} record from SQLite.` });
      setSearchResults(null);
      await onRefresh();
    }
  };

  const handleConsolidate = async () => {
    setFeedback(null);
    const res = await fetch('/api/memories/consolidate', { method: 'POST' });
    if (res.ok) {
      const json = await res.json();
      setConsolidationReport(json.summary);
      await onRefresh();
    }
  };

  const displayedEpisodic = useMemo(
    () => searchResults?.episodic ?? data.episodicMemories,
    [searchResults, data.episodicMemories],
  );
  const displayedSemantic = useMemo(
    () => searchResults?.semantic ?? data.semanticMemories,
    [searchResults, data.semanticMemories],
  );
  const displayedProcedural = useMemo(
    () => searchResults?.procedural ?? data.proceduralSkills,
    [searchResults, data.proceduralSkills],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#1E2836] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs text-[#98A6B8]">
            Local SQLite store · {data.episodicMemories.length} episodic · {data.semanticMemories.length} semantic ·{' '}
            {data.proceduralSkills.length} procedural
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Memory Explorer</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleConsolidate}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#0F141C] px-3.5 py-2 text-xs font-medium text-[#EEF2F7] transition-colors hover:border-[#22D3EE] whitespace-nowrap shrink-0"
          >
            <Layers className="h-3.5 w-3.5" />
            Consolidate Memories
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8] whitespace-nowrap shrink-0"
          >
            {showForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {showForm ? 'Close Form' : `Add ${tab.charAt(0).toUpperCase() + tab.slice(1)}`}
          </button>
        </div>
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

      {consolidationReport && (
        <div className="rounded-md border border-[#22D3EE]/40 bg-[#22D3EE]/5 px-4 py-3 text-xs text-[#EEF2F7]">
          <span className="font-semibold text-[#22D3EE]">Consolidation report: </span>
          {consolidationReport}
        </div>
      )}

      {/* Segmented tabs + search bar */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="inline-flex rounded-md border border-[#1E2836] bg-[#0F141C] p-1" role="tablist" aria-label="Memory category">
          {(['episodic', 'semantic', 'procedural'] as const).map((k) => {
            const count =
              k === 'episodic'
                ? data.episodicMemories.length
                : k === 'semantic'
                  ? data.semanticMemories.length
                  : data.proceduralSkills.length;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={`rounded px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                  tab === k
                    ? 'bg-[#1D2838] text-[#EEF2F7]'
                    : 'text-[#98A6B8] hover:text-[#EEF2F7]'
                }`}
              >
                {k} ({count})
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSearch} className="flex w-full gap-2 md:max-w-md">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#6C7B8F]" />
            <label htmlFor="memory-search" className="sr-only">
              Search memories with hybrid vector similarity
            </label>
            <input
              id="memory-search"
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) setSearchResults(null);
              }}
              placeholder="Search keywords or semantic concepts..."
              className="w-full rounded-md border border-[#2B394D] bg-[#0F141C] py-2 pl-9 pr-3 text-xs text-[#EEF2F7] placeholder:text-[#6C7B8F] focus:border-[#22D3EE] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-md border border-[#2B394D] bg-[#0F141C] px-3.5 py-2 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE] whitespace-nowrap shrink-0"
          >
            Search
          </button>
        </form>
      </div>

      {/* Inline Creation Form */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-lg border border-[#2B394D] bg-[#0F141C] p-5"
        >
          <h2 className="text-sm font-semibold capitalize text-[#EEF2F7]">
            New {tab} memory record
          </h2>

          {tab === 'episodic' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="ep-situation" className="text-xs text-[#98A6B8]">Situation *</label>
                <input
                  id="ep-situation"
                  required
                  value={situation}
                  onChange={(e) => setSituation(e.target.value)}
                  placeholder="Attempted to cross river without cobblestone"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ep-outcome" className="text-xs text-[#98A6B8]">Outcome *</label>
                <input
                  id="ep-outcome"
                  required
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  placeholder="Returned to shore to gather blocks first"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ep-lessons" className="text-xs text-[#98A6B8]">Lessons learned</label>
                <input
                  id="ep-lessons"
                  value={lessons}
                  onChange={(e) => setLessons(e.target.value)}
                  placeholder="Verify block inventory before attempting bridge"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ep-location" className="text-xs text-[#98A6B8]">Location</label>
                <input
                  id="ep-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="x: 120, y: 64, z: -40"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="ep-actions" className="text-xs text-[#98A6B8]">Actions taken (one per line)</label>
                <textarea
                  id="ep-actions"
                  rows={2}
                  value={actionsText}
                  onChange={(e) => setActionsText(e.target.value)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#EEF2F7]">
                <input
                  type="checkbox"
                  checked={success}
                  onChange={(e) => setSuccess(e.target.checked)}
                  className="accent-[#22D3EE]"
                />
                Task succeeded
              </label>
            </div>
          )}

          {tab === 'semantic' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="sem-concept" className="text-xs text-[#98A6B8]">Concept *</label>
                <input
                  id="sem-concept"
                  required
                  value={concept}
                  onChange={(e) => setConcept(e.target.value)}
                  placeholder="Iron smelting prerequisite"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="sem-status" className="text-xs text-[#98A6B8]">Epistemic status</label>
                <select
                  id="sem-status"
                  value={epistemicStatus}
                  onChange={(e) => setEpistemicStatus(e.target.value as EpistemicStatus)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                >
                  <option value="verified">Verified</option>
                  <option value="inferred">Inferred</option>
                  <option value="uncertain">Uncertain</option>
                </select>
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="sem-fact" className="text-xs text-[#98A6B8]">Fact or principle *</label>
                <textarea
                  id="sem-fact"
                  required
                  rows={2}
                  value={fact}
                  onChange={(e) => setFact(e.target.value)}
                  placeholder="Mining iron ore requires at least a stone pickaxe."
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="sem-rel" className="text-xs text-[#98A6B8]">Relationship</label>
                <input
                  id="sem-rel"
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value)}
                  placeholder="iron_ore requires stone_pickaxe"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="sem-source" className="text-xs text-[#98A6B8]">Source</label>
                <input
                  id="sem-source"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
            </div>
          )}

          {tab === 'procedural' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="proc-name" className="text-xs text-[#98A6B8]">Skill name *</label>
                <input
                  id="proc-name"
                  required
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="Construct emergency shelter"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="proc-res" className="text-xs text-[#98A6B8]">Required resources (comma separated)</label>
                <input
                  id="proc-res"
                  value={resourcesText}
                  onChange={(e) => setResourcesText(e.target.value)}
                  placeholder="dirt, cobblestone, torch"
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="proc-desc" className="text-xs text-[#98A6B8]">Description</label>
                <input
                  id="proc-desc"
                  value={skillDesc}
                  onChange={(e) => setSkillDesc(e.target.value)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="proc-pre" className="text-xs text-[#98A6B8]">Preconditions (one per line)</label>
                <textarea
                  id="proc-pre"
                  rows={2}
                  value={preconditionsText}
                  onChange={(e) => setPreconditionsText(e.target.value)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="proc-steps" className="text-xs text-[#98A6B8]">Procedure steps (one per line)</label>
                <textarea
                  id="proc-steps"
                  rows={2}
                  value={stepsText}
                  onChange={(e) => setStepsText(e.target.value)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="proc-out" className="text-xs text-[#98A6B8]">Expected outcome</label>
                <input
                  id="proc-out"
                  value={expectedOutcome}
                  onChange={(e) => setExpectedOutcome(e.target.value)}
                  className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Shared confidence, importance, tags */}
          <div className="grid grid-cols-1 gap-4 border-t border-[#1E2836] pt-4 md:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="mem-conf" className="text-xs text-[#98A6B8]">
                Confidence ({Math.round(confidence * 100)}%)
              </label>
              <input
                id="mem-conf"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={confidence}
                onChange={(e) => setConfidence(Number(e.target.value))}
                className="w-full accent-[#22D3EE]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="mem-imp" className="text-xs text-[#98A6B8]">
                Importance ({Math.round(importance * 100)}%)
              </label>
              <input
                id="mem-imp"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={importance}
                onChange={(e) => setImportance(Number(e.target.value))}
                className="w-full accent-[#22D3EE]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="mem-tags" className="text-xs text-[#98A6B8]">Tags (comma separated)</label>
              <input
                id="mem-tags"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="mining, safety"
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-1.5 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md border border-[#2B394D] px-4 py-2 text-xs font-medium text-[#98A6B8] hover:text-[#EEF2F7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8] disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save to SQLite'}
            </button>
          </div>
        </form>
      )}

      {/* Records List */}
      <div className="rounded-lg border border-[#1E2836] bg-[#0F141C]">
        {tab === 'episodic' && (
          displayedEpisodic.length === 0 ? (
            <EmptyMemoryState label="episodic experiences" onAdd={() => setShowForm(true)} />
          ) : (
            <div className="divide-y divide-[#1E2836]">
              {displayedEpisodic.map((m) => {
                const hit = searchResults?.scores?.episodic?.[m.id];
                return (
                  <article key={m.id} className="space-y-2 p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-mono text-[11px] text-[#6C7B8F]">
                          {m.createdAt.replace('T', ' ').slice(0, 19)} ·{' '}
                          <span className={m.success ? 'text-[#10B981]' : 'text-[#F59E0B]'}>
                            {m.success ? 'Success' : 'Failure'}
                          </span>
                          {' · '}vector: {m.embeddingSource === 'ollama' ? 'Ollama' : 'local lexical'}
                          {hit ? ` · match ${(hit.score * 100).toFixed(0)}% (${hit.reason})` : ''}
                        </p>
                        <h3 className="mt-1 text-sm font-semibold text-[#EEF2F7]">{m.situation}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete('episodic', m.id)}
                        aria-label={`Delete episodic memory ${m.situation}`}
                        className="rounded p-1.5 text-[#6C7B8F] transition-colors hover:bg-[#1E2836] hover:text-[#F43F5E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="text-xs text-[#98A6B8]">
                      <span className="text-[#6C7B8F]">Outcome: </span>
                      {m.outcome}
                    </p>
                    {m.lessons && (
                      <p className="text-xs text-[#98A6B8]">
                        <span className="text-[#6C7B8F]">Lessons: </span>
                        {m.lessons}
                      </p>
                    )}
                    <p className="font-mono text-[11px] text-[#6C7B8F] tabular-nums">
                      Confidence {Math.round(m.confidence * 100)}% · Importance {Math.round(m.importance * 100)}%
                      {m.location ? ` · Location ${m.location}` : ''}
                      {m.tags.length > 0 ? ` · ${m.tags.join(', ')}` : ''}
                    </p>
                  </article>
                );
              })}
            </div>
          )
        )}

        {tab === 'semantic' && (
          displayedSemantic.length === 0 ? (
            <EmptyMemoryState label="semantic knowledge" onAdd={() => setShowForm(true)} />
          ) : (
            <div className="divide-y divide-[#1E2836]">
              {displayedSemantic.map((m) => {
                const hit = searchResults?.scores?.semantic?.[m.id];
                return (
                  <article key={m.id} className="space-y-2 p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-mono text-[11px] text-[#6C7B8F]">
                          {m.epistemicStatus} · source: {m.source} · vector:{' '}
                          {m.embeddingSource === 'ollama' ? 'Ollama' : 'local lexical'}
                          {hit ? ` · match ${(hit.score * 100).toFixed(0)}% (${hit.reason})` : ''}
                        </p>
                        <h3 className="mt-1 text-sm font-semibold text-[#EEF2F7]">{m.concept}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete('semantic', m.id)}
                        aria-label={`Delete semantic memory ${m.concept}`}
                        className="rounded p-1.5 text-[#6C7B8F] transition-colors hover:bg-[#1E2836] hover:text-[#F43F5E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-[#EEF2F7]">{m.fact}</p>
                    {m.relationship && (
                      <p className="font-mono text-[11px] text-[#98A6B8]">Relation: {m.relationship}</p>
                    )}
                    <p className="font-mono text-[11px] text-[#6C7B8F] tabular-nums">
                      Confidence {Math.round(m.confidence * 100)}% · Importance {Math.round(m.importance * 100)}%
                      {m.tags.length > 0 ? ` · ${m.tags.join(', ')}` : ''}
                    </p>
                  </article>
                );
              })}
            </div>
          )
        )}

        {tab === 'procedural' && (
          displayedProcedural.length === 0 ? (
            <EmptyMemoryState label="procedural skills" onAdd={() => setShowForm(true)} />
          ) : (
            <div className="divide-y divide-[#1E2836]">
              {displayedProcedural.map((s) => (
                <article key={s.id} className="space-y-2 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-mono text-[11px] text-[#6C7B8F] tabular-nums">
                        Version {s.version} · {s.attempts} attempts ·{' '}
                        {s.attempts > 0 ? `${Math.round((s.successes / s.attempts) * 100)}% success` : 'untested'}
                      </p>
                      <h3 className="mt-1 text-sm font-semibold text-[#EEF2F7]">{s.name}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete('procedural', s.id)}
                      aria-label={`Delete skill ${s.name}`}
                      className="rounded p-1.5 text-[#6C7B8F] transition-colors hover:bg-[#1E2836] hover:text-[#F43F5E]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {s.description && <p className="text-xs text-[#98A6B8]">{s.description}</p>}
                  {s.requiredResources.length > 0 && (
                    <p className="text-xs text-[#98A6B8]">
                      <span className="text-[#6C7B8F]">Resources: </span>
                      {s.requiredResources.join(', ')}
                    </p>
                  )}
                  {s.procedureSteps.length > 0 && (
                    <ol className="list-inside list-decimal space-y-0.5 text-xs text-[#EEF2F7]">
                      {s.procedureSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  )}
                </article>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}

function EmptyMemoryState({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <div className="px-6 py-16 text-center">
      <p className="text-sm font-medium text-[#EEF2F7]">No {label} stored yet</p>
      <p className="mx-auto mt-1.5 max-w-md text-xs text-[#98A6B8]">
        Project Cortex never seeds fabricated memories. Add a real record to verify SQLite persistence and hybrid semantic retrieval.
      </p>
      <button
        type="button"
        onClick={onAdd}
        className="mt-4 rounded-md border border-[#2B394D] bg-[#141B26] px-4 py-2 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE]"
      >
        Create first record
      </button>
    </div>
  );
}
