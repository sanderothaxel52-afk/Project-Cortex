'use client';

import React, { useState } from 'react';
import { Send, Trash2 } from 'lucide-react';
import type { DashboardBootstrapPayload } from '@/lib/types/cortex';

interface ConsoleViewProps {
  data: DashboardBootstrapPayload;
  onSend: (content: string, includeContext: boolean) => Promise<void>;
  onClear: () => Promise<void>;
}

export default function ConsoleView({ data, onSend, onClear }: ConsoleViewProps) {
  const { conversations, ollama, settings } = data;
  const [input, setInput] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      await onSend(trimmed, includeContext);
      setInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[520px] flex-col space-y-4">
      <div className="flex flex-col gap-3 border-b border-[#1E2836] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs text-[#98A6B8]">
            Local conversation history ·{' '}
            {ollama.reachable && settings.activeReasoningModel
              ? `Active model: ${settings.activeReasoningModel}`
              : 'Ollama offline (messages still persist locally)'}
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Operator Console</h1>
        </div>
        <button
          type="button"
          onClick={onClear}
          disabled={conversations.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#2B394D] bg-[#0F141C] px-3 py-1.5 text-xs font-medium text-[#98A6B8] transition-colors hover:border-[#F43F5E] hover:text-[#F43F5E] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear History
        </button>
      </div>

      {/* Message log */}
      <div className="flex-1 space-y-4 overflow-y-auto rounded-lg border border-[#1E2836] bg-[#0F141C] p-5">
        {conversations.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-[#EEF2F7]">No conversation messages yet</p>
            <p className="mt-1 max-w-md text-xs text-[#98A6B8]">
              Ask {settings.agentName} about active goals, stored memories, or local system status. Responses run strictly through Ollama on localhost — never through cloud APIs.
            </p>
          </div>
        ) : (
          conversations.map((msg) => {
            const isOperator = msg.role === 'operator';
            const isSystem = msg.role === 'system';
            return (
              <div
                key={msg.id}
                className={`max-w-3xl space-y-1.5 rounded-md border p-4 ${
                  isOperator
                    ? 'ml-auto border-[#2B394D] bg-[#141B26]'
                    : isSystem
                      ? 'border-[#F59E0B]/40 bg-[#F59E0B]/5'
                      : 'border-[#1E2836] bg-[#0B0F16]'
                }`}
              >
                <div className="flex items-center justify-between gap-4 text-[11px] font-mono text-[#6C7B8F]">
                  <span className={isOperator ? 'text-[#22D3EE]' : isSystem ? 'text-[#F59E0B]' : 'text-[#10B981]'}>
                    {isOperator ? 'Operator' : isSystem ? 'Local System Notice' : settings.agentName}
                  </span>
                  <span>
                    {msg.createdAt.slice(11, 19)}
                    {msg.modelUsed ? ` · ${msg.modelUsed}` : ''}
                    {msg.latencyMs !== null ? ` · ${Math.round(msg.latencyMs)} ms` : ''}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#EEF2F7]">{msg.content}</p>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="space-y-2.5 rounded-lg border border-[#1E2836] bg-[#0F141C] p-4">
        <label htmlFor="operator-console-input" className="sr-only">
          Message Project Cortex
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id="operator-console-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about stored memories, active goals, or assign an objective..."
            className="flex-1 rounded-md border border-[#2B394D] bg-[#080B10] px-3.5 py-2.5 text-sm text-[#EEF2F7] placeholder:text-[#6C7B8F] focus:border-[#22D3EE] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-[#22D3EE] px-4 py-2.5 text-xs font-semibold text-[#080B10] transition-colors hover:bg-[#38BDF8] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? 'Sending...' : 'Send Message'}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#98A6B8]">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(e) => setIncludeContext(e.target.checked)}
              className="accent-[#22D3EE]"
            />
            Inject active SQLite goals and top retrieved memories into local prompt
          </label>
          {error && <span className="text-[#F43F5E]">{error}</span>}
        </div>
      </form>
    </div>
  );
}
