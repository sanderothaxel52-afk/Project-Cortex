import { NextRequest, NextResponse } from 'next/server';
import {
  pauseTraining,
  resetEmergencyStop,
  resumeTraining,
  runStartTrainingSequence,
  stopTraining,
  triggerEmergencyStop,
} from '@/lib/training/orchestrator';

const ALLOWED_ACTIONS = new Set([
  'start',
  'pause',
  'resume',
  'stop',
  'emergency_stop',
  'reset_emergency',
]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { action?: unknown; reason?: unknown };
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json(
        { error: 'Unsupported training control action.' },
        { status: 400 },
      );
    }

    let payload;
    switch (action) {
      case 'start':
        payload = await runStartTrainingSequence();
        break;
      case 'pause':
        payload = await pauseTraining();
        break;
      case 'resume':
        payload = await resumeTraining();
        break;
      case 'stop':
        payload = await stopTraining();
        break;
      case 'emergency_stop': {
        const reason =
          typeof body.reason === 'string' && body.reason.trim().length > 0
            ? body.reason.trim().slice(0, 200)
            : 'Operator pressed Emergency Stop';
        payload = await triggerEmergencyStop(reason);
        break;
      }
      case 'reset_emergency':
        payload = await resetEmergencyStop();
        break;
      default:
        return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
    }

    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Training control failed.' },
      { status: 500 },
    );
  }
}
