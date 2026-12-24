import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  nextCognitivePhase,
  sortGoalsByPriority,
  transitionControllerStatus,
  upsertWorkingMemory,
} from '@/lib/cognitive/controller';
import {
  appendCognitiveEvent,
  listGoals,
  loadControllerState,
  loadSettings,
  saveControllerState,
  saveSettings,
} from '@/lib/db/sqlite';

export const dynamic = 'force-dynamic';

const ControlSchema = z.object({
  command: z.enum(['start', 'pause', 'resume', 'stop', 'emergency_stop', 'step', 'reset']),
  mode: z.enum(['manual', 'assisted', 'autonomous', 'research']).optional(),
});

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = ControlSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid controller command.' }, { status: 400 });
  }

  const settings = loadSettings();
  let state = loadControllerState();
  const { command, mode } = parsed.data;

  if (mode && mode !== settings.operatingMode) {
    saveSettings({ ...settings, operatingMode: mode });
    state = { ...state, mode };
  }

  if (command === 'step') {
    if (state.status === 'emergency_stopped') {
      return NextResponse.json(
        { error: 'Emergency stop is active. Reset controller before stepping.' },
        { status: 409 },
      );
    }
    const activeGoals = sortGoalsByPriority(listGoals().filter((g) => g.status === 'active'));
    const nextPhase = nextCognitivePhase(state.phase);
    let wm = state.workingMemory;

    if (activeGoals.length > 0) {
      const topGoal = activeGoals[0];
      const updated = upsertWorkingMemory(
        wm,
        {
          id: `goal-${topGoal.id}`,
          label: topGoal.title,
          content: `Priority ${topGoal.priorityScore.toFixed(1)} · ${topGoal.tier.replace('_', ' ')} (${Math.round(topGoal.progress)}% complete)`,
          category: 'goal',
          relevance: Math.min(1, topGoal.priorityScore / 100),
          addedAt: new Date().toISOString(),
        },
        settings.workingMemoryCapacity,
      );
      wm = updated.items;
      state.activeObjective = topGoal.title;
    } else {
      state.activeObjective = null;
    }

    state = {
      ...state,
      phase: nextPhase,
      cycleCount: nextPhase === 'OBSERVE' ? state.cycleCount + 1 : state.cycleCount,
      lastTickAt: new Date().toISOString(),
      workingMemory: wm,
      lastError: null,
    };

    appendCognitiveEvent({
      phase: nextPhase,
      module: 'Cognitive Controller',
      summary: `Stepped loop to ${nextPhase}`,
      detail: state.activeObjective
        ? `Active objective: ${state.activeObjective}. Working memory holds ${wm.length}/${settings.workingMemoryCapacity} items.`
        : `No active goals queued. Working memory holds ${wm.length}/${settings.workingMemoryCapacity} items.`,
      severity: 'info',
    });
  } else {
    const nextStatus = transitionControllerStatus(state.status, command);
    state = {
      ...state,
      status: nextStatus,
      lastTickAt: new Date().toISOString(),
      lastError: command === 'emergency_stop' ? 'Emergency stop triggered by operator.' : null,
      ...(command === 'reset' ? { phase: 'OBSERVE' as const, workingMemory: [] } : {}),
    };

    appendCognitiveEvent({
      phase: state.phase,
      module: 'Cognitive Controller',
      summary: `Controller status changed to ${nextStatus.replace('_', ' ')}`,
      detail: `Command "${command}" executed in ${state.mode} mode.`,
      severity: command === 'emergency_stop' ? 'error' : 'info',
    });
  }

  const saved = saveControllerState(state);
  return NextResponse.json({ controller: saved });
}
