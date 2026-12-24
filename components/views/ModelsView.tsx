'use client';

import React, { useState } from 'react';
import { RefreshCw, Save, TestTube2 } from 'lucide-react';
import { formatBytes } from '@/lib/config/defaults';
import type {
  ComputePreference,
  CortexSettings,
  DashboardBootstrapPayload,
  LoadBehavior,
} from '@/lib/types/cortex';

interface ModelsViewProps {
  data: DashboardBootstrapPayload;
  onSaveSettings: (patch: Partial<CortexSettings>) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export default function ModelsView({ data, onSaveSettings, onRefresh }: ModelsViewProps) {
  const { settings, ollama } = data;
  const [baseUrl, setBaseUrl] = useState(settings.ollamaBaseUrl);
  const [reasoningModel, setReasoningModel] = useState(settings.activeReasoningModel);
  const [embeddingModel, setEmbeddingModel] = useState(settings.activeEmbeddingModel);
  const [contextLength, setContextLength] = useState(settings.contextLength);
  const [temperature, setTemperature] = useState(settings.temperature);
  const [maxOutputTokens, setMaxOutputTokens] = useState(settings.maxOutputTokens);
  const [computePreference, setComputePreference] = useState<ComputePreference>(settings.computePreference);
  const [requestTimeoutMs, setRequestTimeoutMs] = useState(settings.requestTimeoutMs);
  const [loadBehavior, setLoadBehavior] = useState<LoadBehavior>(settings.loadBehavior);

  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);

  const handleCheck = async () => {
    setChecking(true);
    setFeedback(null);
    try {
      await onRefresh();
    } finally {
      setChecking(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveSettings({
        ollamaBaseUrl: baseUrl.trim(),
        activeReasoningModel: reasoningModel.trim(),
        activeEmbeddingModel: embeddingModel.trim(),
        contextLength,
        temperature,
        maxOutputTokens,
        computePreference,
        requestTimeoutMs,
        loadBehavior,
      });
      setFeedback({ tone: 'ok', text: 'Saved local model configuration to SQLite.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    const model = reasoningModel.trim();
    if (!model) {
      setFeedback({ tone: 'err', text: 'Select or enter an installed model name before testing.' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/ollama/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ tone: 'err', text: json.error || 'Local model test failed.' });
      } else {
        setTestResult(`Model replied in ${json.latencyMs ?? 0} ms: "${json.reply}"`);
        setFeedback({ tone: 'ok', text: `Verified local inference on ${model}.` });
      }
      await onRefresh();
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#1E2836] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs text-[#98A6B8]">
            Loopback inference runtime · Never falls back to cloud APIs
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Local Model Manager</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCheck}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#0F141C] px-3.5 py-2 text-xs font-medium text-[#EEF2F7] hover:border-[#22D3EE] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            Check Ollama
          </button>
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || !reasoningModel.trim()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <TestTube2 className="h-3.5 w-3.5" />
            {testing ? 'Testing...' : 'Test Model'}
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

      {testResult && (
        <div className="rounded-md border border-[#22D3EE]/40 bg-[#22D3EE]/5 px-4 py-3 font-mono text-xs text-[#EEF2F7]">
          {testResult}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Status & discovered local models */}
        <section className="rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-5">
          <div className="border-b border-[#1E2836] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Ollama Runtime Status</h2>
            <p className="mt-1 font-mono text-xs text-[#6C7B8F]">{ollama.baseUrl}</p>
          </div>
          <div className="space-y-4 p-5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#98A6B8]">Connection</span>
              <span className={`font-mono font-medium ${ollama.reachable ? 'text-[#10B981]' : 'text-[#F59E0B]'}`}>
                {ollama.reachable ? `● Connected (${ollama.latencyMs ?? 0} ms)` : '▲ Unavailable'}
              </span>
            </div>

            {ollama.error && (
              <div className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/5 p-3 text-xs text-[#EEF2F7]">
                <p className="font-medium text-[#F59E0B]">Local runtime not detected</p>
                <p className="mt-1 text-[#98A6B8]">{ollama.error}</p>
              </div>
            )}

            <p className="text-xs leading-relaxed text-[#98A6B8]">{ollama.installedHint}</p>

            <div className="border-t border-[#1E2836] pt-4">
              <p className="text-xs font-medium text-[#EEF2F7]">
                Installed Local Models ({ollama.models.length})
              </p>
              {ollama.models.length === 0 ? (
                <div className="mt-3 rounded border border-[#1E2836] bg-[#080B10] p-3 font-mono text-[11px] text-[#98A6B8]">
                  <p className="text-[#EEF2F7]">Quick Windows setup:</p>
                  <p className="mt-1.5">1. Install Ollama locally</p>
                  <p>2. Run: ollama serve</p>
                  <p>3. Run: ollama pull llama3.2:3b</p>
                  <p>4. Optional embeddings: ollama pull nomic-embed-text</p>
                </div>
              ) : (
                <ul className="mt-3 divide-y divide-[#1E2836] rounded border border-[#1E2836] bg-[#080B10]">
                  {ollama.models.map((m) => (
                    <li key={m.name} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[#EEF2F7]">{m.name}</p>
                        <p className="text-[11px] text-[#6C7B8F]">
                          {formatBytes(m.sizeBytes)}
                          {m.parameterSize ? ` · ${m.parameterSize}` : ''}
                          {m.quantizationLevel ? ` · ${m.quantizationLevel}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReasoningModel(m.name)}
                        className="rounded border border-[#2B394D] px-2 py-1 text-[11px] text-[#22D3EE] hover:bg-[#141B26] whitespace-nowrap shrink-0"
                      >
                        Select
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {/* Parameters form */}
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-7"
        >
          <div className="border-b border-[#1E2836] pb-3">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Inference Parameters</h2>
            <p className="mt-0.5 text-xs text-[#98A6B8]">
              Only loopback HTTP endpoints (127.0.0.1 or localhost) are accepted.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="ollama-url" className="text-xs text-[#98A6B8]">
                Ollama Endpoint URL
              </label>
              <input
                id="ollama-url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://127.0.0.1:11434"
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="active-model" className="text-xs text-[#98A6B8]">
                Active Reasoning Model
              </label>
              <input
                id="active-model"
                value={reasoningModel}
                onChange={(e) => setReasoningModel(e.target.value)}
                placeholder="e.g. llama3.2:3b or qwen2.5:7b"
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="embed-model" className="text-xs text-[#98A6B8]">
                Embedding Model (optional)
              </label>
              <input
                id="embed-model"
                value={embeddingModel}
                onChange={(e) => setEmbeddingModel(e.target.value)}
                placeholder="e.g. nomic-embed-text"
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ctx-len" className="text-xs text-[#98A6B8]">
                Context Length (tokens)
              </label>
              <input
                id="ctx-len"
                type="number"
                min={512}
                max={131072}
                step={512}
                value={contextLength}
                onChange={(e) => setContextLength(Number(e.target.value))}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="max-tokens" className="text-xs text-[#98A6B8]">
                Max Output Tokens
              </label>
              <input
                id="max-tokens"
                type="number"
                min={64}
                max={16384}
                step={64}
                value={maxOutputTokens}
                onChange={(e) => setMaxOutputTokens(Number(e.target.value))}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="temp-slider" className="text-xs text-[#98A6B8]">
                Temperature ({temperature.toFixed(2)})
              </label>
              <input
                id="temp-slider"
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="mt-2 w-full accent-[#22D3EE]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="timeout-ms" className="text-xs text-[#98A6B8]">
                Request Timeout (ms)
              </label>
              <input
                id="timeout-ms"
                type="number"
                min={3000}
                max={300000}
                step={1000}
                value={requestTimeoutMs}
                onChange={(e) => setRequestTimeoutMs(Number(e.target.value))}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="compute-pref" className="text-xs text-[#98A6B8]">
                Compute Preference
              </label>
              <select
                id="compute-pref"
                value={computePreference}
                onChange={(e) => setComputePreference(e.target.value as ComputePreference)}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              >
                <option value="auto">Auto (GPU when available)</option>
                <option value="gpu">Prefer GPU offload</option>
                <option value="cpu">CPU only</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="load-behavior" className="text-xs text-[#98A6B8]">
                Model Loading Behavior
              </label>
              <select
                id="load-behavior"
                value={loadBehavior}
                onChange={(e) => setLoadBehavior(e.target.value as LoadBehavior)}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              >
                <option value="load_on_demand">Load on demand</option>
                <option value="unload_after_idle">Unload after 5m idle</option>
                <option value="keep_loaded">Keep loaded in RAM/VRAM</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end border-t border-[#1E2836] pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
