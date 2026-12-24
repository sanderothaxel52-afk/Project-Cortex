import { NextRequest, NextResponse } from 'next/server';
import {
  getTrainingStatusPayload,
  updateTrainingConfig,
  updateWindowsStartupSettings,
} from '@/lib/training/orchestrator';
import type { LearningMode, TrainingConfig, WindowsStartupSettings } from '@/lib/training/types';

const ALLOWED_MODES = new Set<LearningMode>([
  'experience_based',
  'skill_learning',
  'reinforcement_learning',
]);

function clampInt(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      trainingConfig?: Partial<TrainingConfig>;
      windowsStartup?: Partial<WindowsStartupSettings>;
    };

    if (body.trainingConfig && typeof body.trainingConfig === 'object') {
      const src = body.trainingConfig;
      const patch: Partial<TrainingConfig> = {};
      if (typeof src.learningMode === 'string' && ALLOWED_MODES.has(src.learningMode as LearningMode)) {
        patch.learningMode = src.learningMode as LearningMode;
      }
      if (typeof src.minecraftEnabled === 'boolean') patch.minecraftEnabled = src.minecraftEnabled;
      if (typeof src.minecraftAuthorizedToConnect === 'boolean') {
        patch.minecraftAuthorizedToConnect = src.minecraftAuthorizedToConnect;
      }
      if (typeof src.minecraftAutoReconnect === 'boolean') {
        patch.minecraftAutoReconnect = src.minecraftAutoReconnect;
      }
      if (typeof src.reinforcementLearningEnabled === 'boolean') {
        patch.reinforcementLearningEnabled = src.reinforcementLearningEnabled;
      }
      if (typeof src.experienceCollectionEnabled === 'boolean') {
        patch.experienceCollectionEnabled = src.experienceCollectionEnabled;
      }
      if (typeof src.backgroundReflectionEnabled === 'boolean') {
        patch.backgroundReflectionEnabled = src.backgroundReflectionEnabled;
      }
      if (typeof src.allowExternalOllamaStopOnExit === 'boolean') {
        patch.allowExternalOllamaStopOnExit = src.allowExternalOllamaStopOnExit;
      }
      const maxDur = clampInt(src.maxDurationMinutes, 5, 1440);
      if (maxDur !== undefined) patch.maxDurationMinutes = maxDur;
      const cp = clampInt(src.checkpointIntervalMinutes, 1, 120);
      if (cp !== undefined) patch.checkpointIntervalMinutes = cp;
      const ram = clampInt(src.maxRamPercent, 40, 95);
      if (ram !== undefined) patch.maxRamPercent = ram;

      updateTrainingConfig(patch);
    }

    if (body.windowsStartup && typeof body.windowsStartup === 'object') {
      const ws = body.windowsStartup;
      const patch: Partial<WindowsStartupSettings> = {};
      if (typeof ws.startAppOnLogin === 'boolean') patch.startAppOnLogin = ws.startAppOnLogin;
      if (typeof ws.startServicesOnLogin === 'boolean') {
        patch.startServicesOnLogin = ws.startServicesOnLogin;
      }
      if (typeof ws.resumePreviousSession === 'boolean') {
        patch.resumePreviousSession = ws.resumePreviousSession;
      }
      if (typeof ws.autoCheckUpdates === 'boolean') patch.autoCheckUpdates = ws.autoCheckUpdates;

      updateWindowsStartupSettings(patch);
    }

    const payload = await getTrainingStatusPayload();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save training configuration.' },
      { status: 500 },
    );
  }
}
