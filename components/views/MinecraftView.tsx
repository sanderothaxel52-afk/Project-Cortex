'use client';

import React, { useState } from 'react';
import { Eye, Save } from 'lucide-react';
import type { CortexSettings, DashboardBootstrapPayload } from '@/lib/types/cortex';

interface MinecraftViewProps {
  data: DashboardBootstrapPayload;
  onSaveSettings: (patch: Partial<CortexSettings>) => Promise<void>;
}

const TOOL_REGISTRY = [
  { signature: 'move_to(position)', summary: 'Pathfinds to target x, y, z via Mineflayer Pathfinder.' },
  { signature: 'explore_area(radius)', summary: 'Samples unexplored chunks around current location.' },
  { signature: 'collect_resource(resource, qty)', summary: 'Locates, navigates to, mines, and gathers target blocks.' },
  { signature: 'craft_item(item, qty)', summary: 'Resolves local recipe and crafts using inventory/table.' },
  { signature: 'inspect_inventory()', summary: 'Returns structured slot, count, and durability list.' },
  { signature: 'inspect_surroundings()', summary: 'Summarizes nearby blocks, entities, light, and biome.' },
  { signature: 'find_block(block_type)', summary: 'Scans loaded chunk radius for closest matching block.' },
  { signature: 'build_structure(blueprint)', summary: 'Validates materials and places blocks from local blueprint.' },
  { signature: 'attack_entity(entity)', summary: 'Engages hostile entity when combat precondition is met.' },
  { signature: 'escape_danger()', summary: 'Retreats along safest path when health drops or threats near.' },
  { signature: 'eat_food()', summary: 'Equips and consumes highest-value edible item in inventory.' },
  { signature: 'return_to_location(position)', summary: 'Navigates back to stored landmark or base coordinate.' },
];

export default function MinecraftView({ data, onSaveSettings }: MinecraftViewProps) {
  const { settings, minecraft } = data;
  const [host, setHost] = useState(settings.minecraftHost);
  const [port, setPort] = useState(settings.minecraftPort);
  const [username, setUsername] = useState(settings.minecraftUsername);
  const [version, setVersion] = useState(settings.minecraftVersion);
  const [auth, setAuth] = useState<'offline' | 'microsoft'>(settings.minecraftAuth);
  const [workerUrl, setWorkerUrl] = useState(settings.minecraftWorkerUrl);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveSettings({
        minecraftHost: host.trim(),
        minecraftPort: port,
        minecraftUsername: username.trim(),
        minecraftVersion: version.trim(),
        minecraftAuth: auth,
        minecraftWorkerUrl: workerUrl.trim(),
      });
      setFeedback({ tone: 'ok', text: 'Saved Minecraft worker target settings to SQLite.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save Minecraft settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#1E2836] pb-5">
        <p className="text-xs text-[#98A6B8]">
          Local Mineflayer sidecar interface · Phase 5 integration target
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-[#EEF2F7]">Minecraft Environment</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#98A6B8]">
          Connects to a local or private LAN Minecraft Java Edition server via an independent Node.js Mineflayer worker. No cloud relay is used.
        </p>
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
        {/* Viewer Slot + Honest Live Telemetry */}
        <section className="space-y-4 lg:col-span-7">
          <div className="flex aspect-video flex-col items-center justify-center rounded-lg border border-[#1E2836] bg-[#0B0F16] p-8 text-center">
            <Eye className="h-8 w-8 text-[#6C7B8F]" />
            <h2 className="mt-3 text-sm font-semibold text-[#EEF2F7]">
              Prismarine Viewer Offline
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#98A6B8]">
              {minecraft.statusMessage}
            </p>
            <p className="mt-3 font-mono text-[11px] text-[#6C7B8F]">
              Worker endpoint: {settings.minecraftWorkerUrl} · Server target: {minecraft.endpoint}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#1E2836] bg-[#1E2836] sm:grid-cols-4">
            <div className="bg-[#0F141C] p-4">
              <p className="text-[11px] text-[#6C7B8F]">Coordinates</p>
              <p className="mt-1 font-mono text-sm text-[#EEF2F7]">—</p>
            </div>
            <div className="bg-[#0F141C] p-4">
              <p className="text-[11px] text-[#6C7B8F]">Health / Hunger</p>
              <p className="mt-1 font-mono text-sm text-[#EEF2F7]">— / —</p>
            </div>
            <div className="bg-[#0F141C] p-4">
              <p className="text-[11px] text-[#6C7B8F]">Biome / Weather</p>
              <p className="mt-1 font-mono text-sm text-[#EEF2F7]">—</p>
            </div>
            <div className="bg-[#0F141C] p-4">
              <p className="text-[11px] text-[#6C7B8F]">Inventory Items</p>
              <p className="mt-1 font-mono text-sm text-[#EEF2F7]">0</p>
            </div>
          </div>
        </section>

        {/* Connection config */}
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-lg border border-[#1E2836] bg-[#0F141C] p-5 lg:col-span-5"
        >
          <div className="border-b border-[#1E2836] pb-3">
            <h2 className="text-sm font-semibold text-[#EEF2F7]">Local Server Configuration</h2>
            <p className="mt-0.5 text-xs text-[#98A6B8]">
              Accepts localhost, 127.0.0.1, or private LAN IPv4 addresses only.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="mc-host" className="text-xs text-[#98A6B8]">Server Address</label>
              <input
                id="mc-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="mc-port" className="text-xs text-[#98A6B8]">Port</label>
              <input
                id="mc-port"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="mc-user" className="text-xs text-[#98A6B8]">Bot Username</label>
              <input
                id="mc-user"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="mc-ver" className="text-xs text-[#98A6B8]">Game Version</label>
              <input
                id="mc-ver"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="mc-auth" className="text-xs text-[#98A6B8]">Authentication Mode</label>
            <select
              id="mc-auth"
              value={auth}
              onChange={(e) => setAuth(e.target.value as 'offline' | 'microsoft')}
              className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
            >
              <option value="offline">Offline / Local Server</option>
              <option value="microsoft">Microsoft (only if server enforces online-mode)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="mc-worker" className="text-xs text-[#98A6B8]">Mineflayer Worker URL</label>
            <input
              id="mc-worker"
              value={workerUrl}
              onChange={(e) => setWorkerUrl(e.target.value)}
              className="w-full rounded-md border border-[#2B394D] bg-[#080B10] px-3 py-2 font-mono text-sm text-[#EEF2F7] focus:border-[#22D3EE] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#22D3EE] px-4 py-2 text-xs font-semibold text-[#080B10] hover:bg-[#38BDF8] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Server Settings'}
          </button>
        </form>
      </div>

      {/* Higher-level tool specification */}
      <section className="rounded-lg border border-[#1E2836] bg-[#0F141C]">
        <div className="border-b border-[#1E2836] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#EEF2F7]">Exposed Action Tool Contract</h2>
          <p className="mt-0.5 text-xs text-[#98A6B8]">
            Structured tools exposed to the reasoning engine once the Mineflayer worker connects
          </p>
        </div>
        <div className="grid grid-cols-1 divide-y divide-[#1E2836] sm:grid-cols-2 lg:grid-cols-3 sm:divide-y-0">
          {TOOL_REGISTRY.map((tool) => (
            <div key={tool.signature} className="border-b border-[#1E2836] p-4 sm:border-r">
              <p className="font-mono text-xs text-[#22D3EE]">{tool.signature}</p>
              <p className="mt-1 text-xs text-[#98A6B8]">{tool.summary}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
