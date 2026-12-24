import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { validateLocalMinecraftHost, validateLoopbackHttpUrl } from '@/lib/config/defaults';
import { appendCognitiveEvent, loadSettings, saveSettings } from '@/lib/db/sqlite';

export const dynamic = 'force-dynamic';

const SettingsPatchSchema = z.object({
  agentName: z.string().trim().min(1).max(48).optional(),
  agentPersona: z.string().trim().min(1).max(600).optional(),
  operatingMode: z.enum(['manual', 'assisted', 'autonomous', 'research']).optional(),
  offlineLock: z.boolean().optional(),
  ollamaBaseUrl: z.string().trim().min(1).max(200).optional(),
  activeReasoningModel: z.string().trim().max(160).optional(),
  activeEmbeddingModel: z.string().trim().max(160).optional(),
  contextLength: z.number().int().min(512).max(131072).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(64).max(16384).optional(),
  computePreference: z.enum(['auto', 'gpu', 'cpu']).optional(),
  requestTimeoutMs: z.number().int().min(3000).max(300000).optional(),
  loadBehavior: z.enum(['keep_loaded', 'unload_after_idle', 'load_on_demand']).optional(),
  workingMemoryCapacity: z.number().int().min(4).max(64).optional(),
  minecraftHost: z.string().trim().min(1).max(120).optional(),
  minecraftPort: z.number().int().min(1).max(65535).optional(),
  minecraftUsername: z.string().trim().min(1).max(32).optional(),
  minecraftAuth: z.enum(['offline', 'microsoft']).optional(),
  minecraftVersion: z.string().trim().min(1).max(24).optional(),
  minecraftWorkerUrl: z.string().trim().min(1).max(200).optional(),
  pythonWorkerUrl: z.string().trim().min(1).max(200).optional(),
});

export async function GET() {
  return NextResponse.json({ settings: loadSettings() });
}

export async function PUT(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = SettingsPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid settings payload.' },
      { status: 400 },
    );
  }

  const patch = parsed.data;
  const current = loadSettings();

  if (patch.ollamaBaseUrl !== undefined) {
    const check = validateLoopbackHttpUrl(patch.ollamaBaseUrl);
    if (!check.valid) return NextResponse.json({ error: check.error }, { status: 400 });
    patch.ollamaBaseUrl = check.normalizedUrl;
  }

  if (patch.minecraftWorkerUrl !== undefined) {
    const check = validateLoopbackHttpUrl(patch.minecraftWorkerUrl);
    if (!check.valid) return NextResponse.json({ error: check.error }, { status: 400 });
    patch.minecraftWorkerUrl = check.normalizedUrl;
  }

  if (patch.pythonWorkerUrl !== undefined) {
    const check = validateLoopbackHttpUrl(patch.pythonWorkerUrl);
    if (!check.valid) return NextResponse.json({ error: check.error }, { status: 400 });
    patch.pythonWorkerUrl = check.normalizedUrl;
  }

  if (patch.minecraftHost !== undefined) {
    const check = validateLocalMinecraftHost(patch.minecraftHost);
    if (!check.valid) return NextResponse.json({ error: check.error }, { status: 400 });
    patch.minecraftHost = check.host;
  }

  const updated = saveSettings({ ...current, ...patch });
  appendCognitiveEvent({
    phase: 'OBSERVE',
    module: 'Settings',
    summary: 'Updated local configuration',
    detail: `Saved to SQLite (${Object.keys(patch).join(', ')}).`,
    severity: 'info',
  });

  return NextResponse.json({ settings: updated });
}
