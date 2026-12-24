import { NextResponse } from 'next/server';
import { appendSetupLog, loadSetupState, saveSetupState } from '@/lib/db/sqlite';

export const dynamic = 'force-dynamic';

export async function POST() {
  const current = loadSetupState();
  const updated = saveSetupState({
    ...current,
    lifecycleState: 'CANCELLED',
    currentTask: 'Setup cancelled by operator. Completed stages are saved and can be resumed.',
    currentStageId: null,
    stages: current.stages.map((s) =>
      s.status === 'in_progress'
        ? { ...s, status: 'cancelled', message: 'Cancelled by operator at checkpoint.' }
        : s,
    ),
  });

  appendSetupLog({
    stage: 'system',
    level: 'warn',
    message: 'Operator requested setup cancellation.',
  });

  return NextResponse.json({ state: updated });
}
