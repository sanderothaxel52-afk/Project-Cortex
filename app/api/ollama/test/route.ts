import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { appendCognitiveEvent, loadSettings } from '@/lib/db/sqlite';
import { generateWithOllama } from '@/lib/ollama/client';

export const dynamic = 'force-dynamic';

const TestSchema = z.object({
  model: z.string().trim().min(1).max(160),
});

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = TestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Model name is required.' }, { status: 400 });
  }

  const settings = loadSettings();
  const result = await generateWithOllama(
    settings,
    [
      {
        role: 'system',
        content: 'Reply with a single short sentence confirming local inference readiness.',
      },
      { role: 'user', content: 'Confirm local model health.' },
    ],
    { modelOverride: parsed.data.model },
  );

  appendCognitiveEvent({
    phase: 'EVALUATE',
    module: 'Model Service',
    summary: result.ok
      ? `Verified local model "${parsed.data.model}"`
      : `Model check failed for "${parsed.data.model}"`,
    detail: result.ok ? `Latency ${result.latencyMs ?? 0}ms.` : result.error || 'Unavailable.',
    severity: result.ok ? 'info' : 'error',
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 503 });
}
