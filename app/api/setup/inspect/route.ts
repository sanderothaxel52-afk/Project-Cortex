import { NextResponse } from 'next/server';
import {
  appendSetupLog,
  loadSettings,
  loadSetupState,
  saveSetupState,
} from '@/lib/db/sqlite';
import { inspectDependencies, inspectHardware } from '@/lib/setup/inspector';
import { selectOptimalModelProfile } from '@/lib/setup/model-selector';
import { probeOllama } from '@/lib/ollama/client';

export const dynamic = 'force-dynamic';

export async function POST() {
  const settings = loadSettings();
  const [hardware, dependencies, ollama] = await Promise.all([
    inspectHardware(),
    inspectDependencies(settings.ollamaBaseUrl),
    probeOllama(settings.ollamaBaseUrl, 1200),
  ]);

  const current = loadSetupState();
  const modelRecommendation = selectOptimalModelProfile(
    hardware,
    ollama.models,
    current.modelProfilePreference,
  );

  const updated = saveSetupState({
    ...current,
    hardware,
    dependencies,
    modelRecommendation,
  });

  appendSetupLog({
    stage: 'system_inspection',
    level: 'info',
    message: 'Refreshed live hardware and runtime inspection.',
    detail: `${hardware.cpuCores} cores, ${(hardware.totalRamBytes / (1024 ** 3)).toFixed(1)} GB RAM, recommended ${modelRecommendation.reasoningModel}.`,
  });

  return NextResponse.json({ state: updated });
}
