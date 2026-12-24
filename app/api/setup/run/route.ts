import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listSetupLogs, getCortexDirectoryLayoutStatus } from '@/lib/db/sqlite';
import { getOfficialSources, runSetupWorkflow } from '@/lib/setup/orchestrator';

export const dynamic = 'force-dynamic';

const RunSetupSchema = z.object({
  profile: z.enum(['minimal', 'full', 'custom']).optional(),
  modelProfilePreference: z.enum(['auto', 'lightweight', 'balanced', 'advanced']).optional(),
  customComponents: z
    .object({
      database: z.boolean(),
      ollama: z.boolean(),
      models: z.boolean(),
      embeddings: z.boolean(),
      minecraftWorker: z.boolean(),
      learningWorker: z.boolean(),
    })
    .optional(),
  resumeFromCheckpoint: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  let raw: unknown = {};
  try {
    raw = await req.json();
  } catch {
    raw = {};
  }

  const parsed = RunSetupSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid setup request.' },
      { status: 400 },
    );
  }

  const state = await runSetupWorkflow(parsed.data);
  return NextResponse.json({
    state,
    logs: listSetupLogs(200),
    officialSources: getOfficialSources(),
    directories: getCortexDirectoryLayoutStatus(),
    setupCompleted:
      state.lifecycleState === 'COMPLETED' ||
      state.lifecycleState === 'COMPLETED_WITH_WARNINGS',
  });
}
