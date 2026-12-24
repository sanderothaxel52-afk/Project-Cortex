'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  BrainCircuit,
  Cpu,
  Database,
  Gamepad2,
  GitBranch,
  LayoutDashboard,
  Menu,
  MessageSquare,
  OctagonX,
  Settings,
  ShieldCheck,
  Target,
  Wrench,
  X,
} from 'lucide-react';
import OverviewView from '@/components/views/OverviewView';
import SetupCenterView from '@/components/views/SetupCenterView';
import BrainView from '@/components/views/BrainView';
import DecisionsView from '@/components/views/DecisionsView';
import MemoriesView from '@/components/views/MemoriesView';
import GoalsView from '@/components/views/GoalsView';
import MinecraftView from '@/components/views/MinecraftView';
import LearningView from '@/components/views/LearningView';
import ModelsView from '@/components/views/ModelsView';
import ConsoleView from '@/components/views/ConsoleView';
import SettingsView from '@/components/views/SettingsView';
import type {
  CortexSettings,
  DashboardBootstrapPayload,
  NavSection,
  OperatingMode,
} from '@/lib/types/cortex';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'setup', label: 'Setup Center', icon: Wrench },
  { id: 'brain', label: 'Brain', icon: BrainCircuit },
  { id: 'decisions', label: 'Decisions', icon: GitBranch },
  { id: 'memories', label: 'Memories', icon: Database },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'minecraft', label: 'Minecraft', icon: Gamepad2 },
  { id: 'learning', label: 'Learning', icon: Activity },
  { id: 'models', label: 'Models', icon: Cpu },
  { id: 'console', label: 'Console', icon: MessageSquare },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MODE_OPTIONS: Array<{ id: OperatingMode; label: string }> = [
  { id: 'manual', label: 'Manual' },
  { id: 'assisted', label: 'Assisted' },
  { id: 'autonomous', label: 'Autonomous' },
  { id: 'research', label: 'Research' },
];

export default function CortexShell() {
  const [section, setSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState<DashboardBootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyControl, setBusyControl] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBootstrap = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      const res = await fetch('/api/bootstrap', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Local backend returned HTTP ${res.status}.`);
      const payload = (await res.json()) as DashboardBootstrapPayload;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach local Cortex backend.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/bootstrap', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Local backend returned HTTP ${res.status}.`);
        return (await res.json()) as DashboardBootstrapPayload;
      })
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to reach local Cortex backend.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveSettings = async (patch: Partial<CortexSettings>) => {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to save local settings.');
    await loadBootstrap(false);
  };

  const handleControllerCommand = async (
    command: 'start' | 'pause' | 'resume' | 'stop' | 'emergency_stop' | 'step' | 'reset',
    mode?: OperatingMode,
  ) => {
    setBusyControl(true);
    setError(null);
    try {
      const res = await fetch('/api/cognitive/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, mode }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Controller command failed.');
      await loadBootstrap(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update controller.');
    } finally {
      setBusyControl(false);
    }
  };

  const handleModeSwitch = async (mode: OperatingMode) => {
    setBusyControl(true);
    try {
      await handleSaveSettings({ operatingMode: mode });
      await fetch('/api/cognitive/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: 'pause', mode }),
      });
      await loadBootstrap(false);
    } finally {
      setBusyControl(false);
    }
  };

  const handleSendMessage = async (content: string, includeContext: boolean) => {
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, includeContext }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to send message.');
    await loadBootstrap(false);
  };

  const handleClearConversations = async () => {
    await fetch('/api/conversations', { method: 'DELETE' });
    await loadBootstrap(false);
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0];

  const selectSection = (next: NavSection) => {
    setSection(next);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[#080B10] text-[#EEF2F7]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[#1E2836] bg-[#0B0F16] lg:flex">
        <div className="flex h-16 items-center border-b border-[#1E2836] px-6">
          <span className="text-base font-semibold tracking-tight text-[#EEF2F7] whitespace-nowrap">
            Project Cortex
          </span>
        </div>

        <nav className="flex-1 space-y-0.5 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#141D2B] text-[#EEF2F7]'
                    : 'text-[#98A6B8] hover:bg-[#111722] hover:text-[#EEF2F7]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#22D3EE]' : 'text-[#6C7B8F]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#1E2836] p-4 text-xs text-[#6C7B8F]">
          <p className="inline-flex items-center gap-1.5 font-medium text-[#10B981]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Offline First · Local SQLite
          </p>
          <p className="mt-1">No cloud APIs or telemetry</p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex lg:hidden"
          >
            <div
              className="fixed inset-0 bg-black/70"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-64 flex-col border-r border-[#1E2836] bg-[#0B0F16]">
              <div className="flex h-14 items-center justify-between border-b border-[#1E2836] px-5">
                <span className="text-sm font-semibold text-[#EEF2F7]">Project Cortex</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded p-1.5 text-[#98A6B8] hover:text-[#EEF2F7]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-0.5 p-3" aria-label="Mobile navigation">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectSection(item.id)}
                      className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                        active ? 'bg-[#141D2B] text-[#EEF2F7]' : 'text-[#98A6B8]'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${active ? 'text-[#22D3EE]' : 'text-[#6C7B8F]'}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimal sticky top header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#1E2836] bg-[#080B10]/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-[#1E2836] p-2 text-[#98A6B8] hover:text-[#EEF2F7] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="truncate text-sm font-semibold text-[#EEF2F7] whitespace-nowrap">
              {activeNav.label}
            </span>
            <span className="hidden text-xs text-[#6C7B8F] sm:inline whitespace-nowrap">
              / {data?.settings.offlineLock ? 'Offline Lock Active' : 'Local Mode'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {data && (
              <button
                type="button"
                disabled={busyControl}
                onClick={() => void handleControllerCommand('emergency_stop')}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#F43F5E]/50 bg-[#F43F5E]/10 px-3 py-1.5 text-xs font-semibold text-[#F43F5E] transition-colors hover:bg-[#F43F5E]/20 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <OctagonX className="h-3.5 w-3.5" />
                Emergency Stop
              </button>
            )}
          </div>
        </header>

        {/* Operating Mode Toolbar (below header, inside workspace) */}
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2836] bg-[#0B0F16] px-4 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#6C7B8F]">Mode</span>
              <div className="inline-flex rounded-md border border-[#1E2836] bg-[#080B10] p-0.5" role="group" aria-label="Operating mode">
                {MODE_OPTIONS.map((m) => {
                  const active = data.settings.operatingMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={busyControl}
                      onClick={() => void handleModeSwitch(m.id)}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#1D2838] text-[#22D3EE]'
                          : 'text-[#98A6B8] hover:text-[#EEF2F7]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-3 font-mono text-xs text-[#98A6B8] tabular-nums">
              <span>
                Status:{' '}
                <strong
                  className={
                    data.controller.status === 'emergency_stopped'
                      ? 'text-[#F43F5E]'
                      : data.controller.status === 'running'
                        ? 'text-[#10B981]'
                        : 'text-[#EEF2F7]'
                  }
                >
                  {data.controller.status.replace('_', ' ')}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Ollama:{' '}
                <strong className={data.ollama.reachable ? 'text-[#10B981]' : 'text-[#F59E0B]'}>
                  {data.ollama.reachable ? 'Connected' : 'Offline'}
                </strong>
              </span>
            </div>
          </div>
        )}

        {/* Active View Viewport */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {error && (
            <div className="mb-6 rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-4 py-3 text-xs text-[#F43F5E]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-lg border border-[#1E2836] bg-[#0F141C]"
                />
              ))}
              <div className="h-72 rounded-lg border border-[#1E2836] bg-[#0F141C] lg:col-span-4" />
            </div>
          ) : data ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={section}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {section === 'overview' && (
                  <OverviewView
                    data={data}
                    onNavigate={selectSection}
                    onRefresh={() => loadBootstrap(false)}
                    isRefreshing={refreshing}
                  />
                )}
                {section === 'setup' && (
                  <SetupCenterView
                    onSetupChanged={() => loadBootstrap(false)}
                    onOpenOverview={() => selectSection('overview')}
                  />
                )}
                {section === 'brain' && (
                  <BrainView
                    data={data}
                    onCommand={(cmd) => handleControllerCommand(cmd)}
                    busy={busyControl}
                  />
                )}
                {section === 'decisions' && <DecisionsView data={data} />}
                {section === 'memories' && (
                  <MemoriesView data={data} onRefresh={() => loadBootstrap(false)} />
                )}
                {section === 'goals' && (
                  <GoalsView data={data} onRefresh={() => loadBootstrap(false)} />
                )}
                {section === 'minecraft' && (
                  <MinecraftView data={data} onSaveSettings={handleSaveSettings} />
                )}
                {section === 'learning' && <LearningView data={data} />}
                {section === 'models' && (
                  <ModelsView
                    data={data}
                    onSaveSettings={handleSaveSettings}
                    onRefresh={() => loadBootstrap(false)}
                  />
                )}
                {section === 'console' && (
                  <ConsoleView
                    data={data}
                    onSend={handleSendMessage}
                    onClear={handleClearConversations}
                  />
                )}
                {section === 'settings' && (
                  <SettingsView
                    data={data}
                    onSaveSettings={handleSaveSettings}
                    onOpenSetup={() => selectSection('setup')}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="rounded-lg border border-[#1E2836] bg-[#0F141C] p-10 text-center text-sm text-[#98A6B8]">
              Unable to load local workspace data.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
